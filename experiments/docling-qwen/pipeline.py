"""Experiment: reading borehole logs without a separate OCR stage.

    PDF page image ─► Granite-Docling v2 (500M) ─► DocLang ─► docling-core DoclingDocument (tables, text, reading order)
      ─► Qwen3.5 0.8B, decoding constrained to schema.json (xgrammar) ─► automated validation
      ─► validated JSON, or the flagged records for manual review

Runs entirely on Modal: the public PDFs are downloaded from their publishers into the Volume `geomodel3d-docling`,
the models from Hugging Face into the same Volume, and only the extracted records, checks and scores come back.
Only logs that print each borehole's position are used (see sources.json). The answer keys are not in this
repository: the local entrypoint reads them from git history (bench/annotations at 0.31.0) and sends them with the
call, for scoring only.

    ~/.venvs/modal-cli/bin/modal run --detach experiments/docling-qwen/pipeline.py
"""
import json
import pathlib
import subprocess
import time

import modal

HERE = pathlib.Path(__file__).parent
APP = modal.App("geomodel3d-docling-qwen")
VOL = modal.Volume.from_name("geomodel3d-docling", create_if_missing=True)
GRANITE = "ibm-granite/granite-docling-v2-500m"
QWEN = "Qwen/Qwen3.5-0.8B"
DPI = 144  # as the Granite-Docling v2 card renders PDF pages

image = (
    modal.Image.debian_slim(python_version="3.12")
    .apt_install("libgl1", "libglib2.0-0")
    .pip_install("torch", "torchvision", "transformers>=5.23.0", "accelerate", "pillow", "pypdfium2",
                 "docling-core", "xgrammar", "jsonschema", "requests",
                 "onnxruntime", "opencv-python-headless", "scipy", "pyyaml", "numpy", "huggingface_hub")
    .env({"HF_HOME": "/vol/hf", "TOKENIZERS_PARALLELISM": "false", "TRITON_DEFAULT_FP_FUSION": "1"})
    .add_local_file(HERE / "schema.json", "/root/schema.json")
    .add_local_file(HERE / "sources.json", "/root/sources.json")
)
SECRETS = [modal.Secret.from_name("huggingface-secret-2")]


# ---------- 1. the public PDFs, from their publishers into the Volume ----------

@APP.function(image=image, volumes={"/vol": VOL}, timeout=1800)
def fetch(cases: list[dict]) -> dict:
    import hashlib, io, zipfile, requests
    out = {}
    pdfs = pathlib.Path("/vol/pdfs"); pdfs.mkdir(parents=True, exist_ok=True)
    for c in cases:
        dest = pdfs / f"{c['id']}.pdf"
        if not dest.exists():
            r = requests.get(c["url"], timeout=300, headers={"User-Agent": "Mozilla/5.0 (research client)"})
            r.raise_for_status()
            data = r.content
            if c.get("zip_member"):
                with zipfile.ZipFile(io.BytesIO(data)) as z:
                    name = next(n for n in z.namelist() if n.endswith(c["zip_member"]))
                    data = z.read(name)
            if not data.startswith(b"%PDF"):
                out[c["id"]] = {"error": "not a PDF"}; continue
            dest.write_bytes(data)
        data = dest.read_bytes()
        out[c["id"]] = {"bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}
    VOL.commit()
    return out


# ---------- 2–6. parse, extract, validate, score: one GPU container ----------

SYSTEM = """You read geotechnical borehole logs that a document parser has converted to text and tables, and you return
the data as JSON following the given schema. Rules:
- Use only what the document prints. Copy numbers exactly as printed. Never compute, convert or guess a value.
- One entry per borehole. A log over several sheets is one borehole.
- position_as_printed: the borehole's coordinates exactly as printed (e.g. "北緯 36° 19' 54" 東経 139° 49' 23"",
  "533654.0 E; 6909338.8 N", "X: 151269.0 Y: 211231.0"); null if none is printed.
- coordinate_system_as_printed: the coordinate system or grid datum as printed (e.g. "MGA Zone 56", "Lambert"); null if none.
- ground_level: the elevation of the ground surface at the borehole (e.g. 孔口標高, SURFACE RL, Z, maaiveld).
- final_depth: the depth the borehole was drilled to (e.g. 総掘進長, "completed at", end of hole).
- layers: from the top down. top_depth and base_depth are depths below ground as printed. If the log gives a layer's
  boundary only as a reduced level or elevation (R.L., 標高), put that level in base_level and leave base_depth null.
  description: the soil or rock name and its description, as printed. material: the main material of the layer.
- spt: each standard penetration test: its depth and its N value; refusal true when the test stopped short (e.g. 50/12).
- groundwater_depth: the water level depth in the hole (e.g. 孔内水位), null if none.
- If the document contains no borehole log, return {"boreholes": []}."""


@APP.cls(image=image, gpu="L40S", volumes={"/vol": VOL}, secrets=SECRETS, timeout=3600, max_containers=1)
class Pipeline:
    @modal.enter()
    def load(self):
        import torch, xgrammar as xgr
        from transformers import AutoModelForImageTextToText, AutoProcessor
        self.torch = torch
        self.gd_proc = AutoProcessor.from_pretrained(GRANITE)
        self.gd = AutoModelForImageTextToText.from_pretrained(GRANITE, dtype=torch.bfloat16, device_map="cuda")
        self.q_proc = AutoProcessor.from_pretrained(QWEN)
        self.qwen = AutoModelForImageTextToText.from_pretrained(QWEN, dtype=torch.bfloat16, device_map="cuda")
        self.schema = json.loads(pathlib.Path("/root/schema.json").read_text())
        tok = self.q_proc.tokenizer
        vocab = self.qwen.get_output_embeddings().weight.shape[0]
        info = xgr.TokenizerInfo.from_huggingface(tok, vocab_size=vocab)
        self.grammar = xgr.GrammarCompiler(info).compile_json_schema(json.dumps(self.schema))
        VOL.commit()

    # Granite-Docling v2 on one page image: DocLang, as its model card runs it (density router, then greedy decoding).
    def doclang(self, image):
        torch, proc, model = self.torch, self.gd_proc, self.gd
        messages = [{"role": "user", "content": [{"type": "image", "image": image}, {"type": "text", "text": "<doclang>"}]}]
        def prepare(fine_route=False):
            return proc.apply_chat_template(messages, add_generation_prompt=True, tokenize=True, return_dict=True,
                                            return_tensors="pt", processor_kwargs={"fine_route": fine_route}
                                            ).to(model.device, dtype=torch.bfloat16)
        inputs = prepare()
        fine = bool(model.model.predict_fine_route(inputs["pixel_values"], inputs["pixel_attention_mask"])[0])
        if fine:
            inputs = prepare(fine_route=True)
        with torch.inference_mode():
            out = model.generate(**inputs, max_new_tokens=16384, do_sample=False)
        new = out[0, inputs["input_ids"].shape[1]:]
        text = proc.decode(new, skip_special_tokens=False).removesuffix(proc.tokenizer.eos_token)
        return text, fine, int(new.shape[0])

    def extract(self, document_text):
        return qwen_extract(self.torch, self.q_proc, self.qwen, self.grammar, "Document (converted by Docling)", document_text)

    @modal.method()
    def run(self, case: dict, truth: dict | None) -> dict:
        import pypdfium2 as pdfium
        from docling_core.transforms.deserializer.doclang import DocLangDocDeserializer
        res = {"id": case["id"], "format": case["format"], "pages": case["pages"]}
        outdir = pathlib.Path(f"/vol/out/{case['id']}"); outdir.mkdir(parents=True, exist_ok=True)
        pdf = pdfium.PdfDocument(f"/vol/pdfs/{case['id']}.pdf")
        md_pages, parse = [], []
        for n in case["pages"]:
            img = pdf[n - 1].render(scale=DPI / 72).to_pil().convert("RGB")
            t0 = time.time()
            dl, fine, ntok = self.doclang(img)
            secs = time.time() - t0
            try:
                doc = DocLangDocDeserializer().deserialize_str(dl)
                md = doc.export_to_markdown()
                (outdir / f"p{n}.docling.json").write_text(json.dumps(doc.export_to_dict(), ensure_ascii=False))
                err = None
            except Exception as e:  # keep the page: its DocLang is still saved
                md, err = "", f"{type(e).__name__}: {e}"
            (outdir / f"p{n}.doclang").write_text(dl)
            (outdir / f"p{n}.md").write_text(md)
            md_pages.append(f"<!-- page {n} -->\n{md}")
            parse.append({"page": n, "image": list(img.size), "fine_route": fine, "tokens": ntok,
                          "seconds": round(secs, 1), "markdown_chars": len(md), "tables": md.count("\n|---") + md.count("\n| ---"),
                          "deserialize_error": err})
        res["parse"] = parse
        document = "\n\n".join(md_pages)
        t0 = time.time()
        raw, prompt_tokens, out_tokens = self.extract(document)
        res["extract"] = {"seconds": round(time.time() - t0, 1), "prompt_tokens": prompt_tokens, "output_tokens": out_tokens}
        (outdir / "extraction.json").write_text(raw)
        try:
            data = json.loads(raw)
        except json.JSONDecodeError as e:
            res["extract"]["error"] = f"not JSON: {e}"
            VOL.commit()
            return res
        res["validation"] = validate(data, self.schema, document)
        res["extraction"] = data
        if truth is not None:
            res["score"] = score(res["validation"], truth)
        (outdir / "result.json").write_text(json.dumps(res, ensure_ascii=False, indent=1))
        VOL.commit()
        return res


def load_qwen():
    """Qwen3.5 0.8B and its JSON-schema grammar (xgrammar), shared by both routes."""
    import torch, xgrammar as xgr
    from transformers import AutoModelForImageTextToText, AutoProcessor
    proc = AutoProcessor.from_pretrained(QWEN)
    model = AutoModelForImageTextToText.from_pretrained(QWEN, dtype=torch.bfloat16, device_map="cuda")
    schema = json.loads(pathlib.Path("/root/schema.json").read_text())
    info = xgr.TokenizerInfo.from_huggingface(proc.tokenizer, vocab_size=model.get_output_embeddings().weight.shape[0])
    return proc, model, xgr.GrammarCompiler(info).compile_json_schema(json.dumps(schema)), schema


def qwen_extract(torch, proc, model, grammar, intro, document_text):
    """Qwen3.5 0.8B reads the document and writes the boreholes; xgrammar keeps every token inside the schema."""
    import xgrammar as xgr
    messages = [{"role": "system", "content": [{"type": "text", "text": SYSTEM}]},
                {"role": "user", "content": [{"type": "text", "text":
                    intro + ":\n\n" + document_text + "\n\nReturn the boreholes as JSON."}]}]
    kw = dict(add_generation_prompt=True, tokenize=True, return_dict=True, return_tensors="pt")
    try:
        inputs = proc.apply_chat_template(messages, enable_thinking=False, **kw)
    except TypeError:
        inputs = proc.apply_chat_template(messages, **kw)
    inputs = inputs.to(model.device)
    lp = xgr.contrib.hf.LogitsProcessor(grammar)
    with torch.inference_mode():
        out = model.generate(**inputs, max_new_tokens=8000, do_sample=False, logits_processor=[lp])
    new = out[0, inputs["input_ids"].shape[1]:]
    return proc.decode(new, skip_special_tokens=True), int(inputs["input_ids"].shape[1]), int(new.shape[0])


def finish(res, raw, document, schema, truth, outdir):
    """Parse the extraction, validate it, score it, and save the result on the Volume."""
    (outdir / "extraction.json").write_text(raw)
    try:
        data = json.loads(raw)
    except json.JSONDecodeError as e:
        res["extract"]["error"] = f"not JSON: {e}"
        return res
    res["validation"] = validate(data, schema, document)
    res["extraction"] = data
    if truth is not None:
        res["score"] = score(res["validation"], truth)
    (outdir / "result.json").write_text(json.dumps(res, ensure_ascii=False, indent=1))
    return res


# ---------- route 2: the PDF's own text, or PP-OCRv6 small (as the app reads), then Qwen ----------

PPOCR = {"det": ("PaddlePaddle/PP-OCRv6_small_det_onnx", "28fe5895c24fd108c19eb3e8479f4ab385fbfc62"),
         "rec": ("PaddlePaddle/PP-OCRv6_small_rec_onnx", "b8f84f0b80c529de40b4fbb3544b84fa7233a513")}
READ_DPI, MAX_READ_PIXELS = 150, 6e6  # src/docread/pdftext.ts


class PPOCRv6:
    """A port of src/docread/ocr.ts and the reading loop of ocr.worker.ts: the same models (pinned as in
    scripts/fetch-ocr-models.mjs), the same pre- and post-processing."""

    def __init__(self):
        import onnxruntime as ort, yaml
        from huggingface_hub import hf_hub_download
        files = {k: (hf_hub_download(r, "inference.onnx", revision=v), hf_hub_download(r, "inference.yml", revision=v))
                 for k, (r, v) in PPOCR.items()}
        det_yml = yaml.safe_load(open(files["det"][1])); rec_yml = yaml.safe_load(open(files["rec"][1]))
        post = det_yml["PostProcess"]
        norm = next(o["NormalizeImage"] for o in det_yml["PreProcess"]["transform_ops"] if "NormalizeImage" in o)
        self.thresh, self.box_thresh, self.unclip = post["thresh"], post["box_thresh"], post["unclip_ratio"]
        self.mean, self.std = norm["mean"], norm["std"]
        self.classes = ["", *map(str, rec_yml["PostProcess"]["character_dict"]), " "]
        opts = ort.SessionOptions(); opts.intra_op_num_threads = 8
        self.det = ort.InferenceSession(files["det"][0], opts, providers=["CPUExecutionProvider"])
        self.rec = ort.InferenceSession(files["rec"][0], opts, providers=["CPUExecutionProvider"])

    def recognise(self, img):
        import cv2, numpy as np
        h, w = img.shape[:2]
        rw = max(1, min(3200, int(np.ceil(48 * w / h)))); width = max(320, rw)
        px = cv2.resize(img, (rw, 48), interpolation=cv2.INTER_LINEAR)[:, :, ::-1]  # RGB -> BGR
        x = np.zeros((1, 3, 48, width), np.float32)
        x[0, :, :, :rw] = ((px.astype(np.float32) / 255 - 0.5) / 0.5).transpose(2, 0, 1)
        out = self.rec.run(None, {self.rec.get_inputs()[0].name: x})[0][0]  # T × C
        best = out.argmax(1); text, prev, conf, k = "", 0, 0.0, 0
        for t, c in enumerate(best):
            if c != 0 and c != prev:
                text += self.classes[c] if c < len(self.classes) else ""; conf += float(out[t, c]); k += 1
            prev = c
        return text.strip(), (conf / k if k else 0.0)

    def read_box(self, img):
        import numpy as np
        both = lambda: max((self.recognise(np.rot90(img, 1)), self.recognise(np.rot90(img, -1))), key=lambda r: r[1])
        tall = img.shape[0] / img.shape[1]
        r = both() if tall >= 1.5 else self.recognise(img)
        if 0.8 < tall < 1.5 and r[1] < 0.8:
            t = both()
            if t[0] and t[1] > r[1] + 0.1:
                r = t
        return r

    def read(self, img):
        """Lines with their boxes, in page pixels, sorted top to bottom."""
        import cv2, numpy as np
        from scipy import ndimage
        H, W = img.shape[:2]
        w, h = max(32, round(W / 32) * 32), max(32, round(H / 32) * 32)
        px = cv2.resize(img, (w, h), interpolation=cv2.INTER_LINEAR)[:, :, ::-1].astype(np.float32) / 255
        x = ((px - np.array(self.mean, np.float32)) / np.array(self.std, np.float32)).transpose(2, 0, 1)[None]
        prob = self.det.run(None, {self.det.get_inputs()[0].name: x})[0][0, 0]
        labels, n = ndimage.label(prob > self.thresh)
        lines = []
        for i, sl in enumerate(ndimage.find_objects(labels), start=1):
            if sl is None:
                continue
            y0, y1, x0, x1 = sl[0].start, sl[0].stop - 1, sl[1].start, sl[1].stop - 1
            bw, bh = x1 - x0 + 1, y1 - y0 + 1
            if min(bw, bh) < 3 or prob[sl][labels[sl] == i].mean() < self.box_thresh:
                continue
            d = bw * bh * self.unclip / (2 * (bw + bh))
            bx0, by0 = max(0, (x0 - d) / w * W), max(0, (y0 - d) / h * H)
            bx1, by1 = min(W, (x1 + 1 + d) / w * W), min(H, (y1 + 1 + d) / h * H)
            c = img[int(by0):int(np.ceil(by1)), int(bx0):int(np.ceil(bx1))]
            if c.shape[0] < 1 or c.shape[1] < 1:
                continue
            text, conf = self.read_box(np.ascontiguousarray(c))
            if text:
                lines.append({"text": text, "conf": round(conf, 3), "x0": bx0, "y0": by0, "x1": bx1, "y1": by1})
        return sorted(lines, key=lambda l: (l["y0"], l["x0"]))


def text_layer_lines(page, scale):
    """The PDF's own text as runs with their boxes, in page pixels at `scale` (pdfium's text rectangles)."""
    tp = page.get_textpage(); H = page.get_height(); lines = []
    for i in range(tp.count_rects()):
        l, b, r, t = tp.get_rect(i)
        text = tp.get_text_bounded(l, b, r, t).strip()
        if text:
            lines.append({"text": text, "x0": l * scale, "y0": (H - t) * scale, "x1": r * scale, "y1": (H - b) * scale})
    return sorted(lines, key=lambda l: (l["y0"], l["x0"]))


def layout_text(lines, width, cols=160):
    """The lines laid out as on the page, in monospaced text: rows of lines at one height, each placed at its column."""
    if not lines:
        return ""
    hs = sorted(l["y1"] - l["y0"] for l in lines); h = hs[len(hs) // 2] or 10
    rows, cur, top = [], [], None
    for l in sorted(lines, key=lambda l: ((l["y0"] + l["y1"]) / 2, l["x0"])):
        cy = (l["y0"] + l["y1"]) / 2
        if top is not None and cy - top > 0.6 * h:
            rows.append(cur); cur = []
        if not cur:
            top = cy
        cur.append(l)
    rows.append(cur)
    out = []
    for row in rows:
        s = ""
        for l in sorted(row, key=lambda l: l["x0"]):
            col = int(l["x0"] / width * cols)
            s += (" " * max(1, col - len(s)) if s else " " * col) + l["text"]
        out.append(s.rstrip())
    return "\n".join(out)


@APP.cls(image=image, gpu="L40S", volumes={"/vol": VOL}, secrets=SECRETS, timeout=3600, max_containers=1)
class OcrPipeline:
    @modal.enter()
    def load(self):
        import torch
        self.torch = torch
        self.ocr = PPOCRv6()
        self.q_proc, self.qwen, self.grammar, self.schema = load_qwen()
        VOL.commit()

    @modal.method()
    def run(self, case: dict, truth: dict | None) -> dict:
        import numpy as np, pypdfium2 as pdfium
        res = {"id": case["id"], "format": case["format"], "pages": case["pages"], "route": "text layer or PP-OCRv6 + Qwen"}
        outdir = pathlib.Path(f"/vol/out-ocr/{case['id']}"); outdir.mkdir(parents=True, exist_ok=True)
        pdf = pdfium.PdfDocument(f"/vol/pdfs/{case['id']}.pdf")
        pages_text, parse = [], []
        for n in case["pages"]:
            page = pdf[n - 1]
            scale = min(READ_DPI / 72, (MAX_READ_PIXELS / (page.get_width() * page.get_height())) ** 0.5)
            t0 = time.time()
            lines = text_layer_lines(page, scale)
            source = "text layer"
            if sum(len(l["text"]) for l in lines) < 30:  # no usable text: a scan, read by OCR as the app does
                img = np.ascontiguousarray(np.asarray(page.render(scale=scale).to_pil().convert("RGB")))
                lines, source = self.ocr.read(img), "PP-OCRv6"
            text = layout_text(lines, page.get_width() * scale)
            (outdir / f"p{n}.txt").write_text(text)
            pages_text.append(f"--- page {n} ---\n{text}")
            parse.append({"page": n, "source": source, "lines": len(lines), "seconds": round(time.time() - t0, 1),
                          "chars": len(text)})
        res["parse"] = parse
        document = "\n\n".join(pages_text)
        t0 = time.time()
        raw, pt, ot = qwen_extract(self.torch, self.q_proc, self.qwen, self.grammar,
                                   "Document text (from the PDF's text or OCR; each line placed where it is on the page)",
                                   document)
        res["extract"] = {"seconds": round(time.time() - t0, 1), "prompt_tokens": pt, "output_tokens": ot}
        res = finish(res, raw, document, self.schema, truth, outdir)
        VOL.commit()
        return res


# ---------- validation: what a database may take, and what goes to review ----------

import re

NUM = re.compile(r"[-−+]?\d+(?:[.,]\d+)?")


def numbers_in(text):
    return {round(float(m.replace("−", "-").replace(",", ".")), 4) for m in NUM.findall(text)}


def parse_position(text):
    """Latitude and longitude (DMS or decimal), or a projected pair, from the position as printed."""
    if not text:
        return None
    t = text.replace("′", "'").replace("’", "'").replace("″", '"').replace("”", '"').replace("゜", "°").replace("゚", "°")
    dms = re.findall(r"(\d{1,3})\s*[°度]\s*(\d{1,2})\s*['分]\s*(\d{1,2}(?:\.\d+)?)", t)
    if len(dms) >= 2:
        (a, b, c), (d, e, f) = dms[:2]
        return {"kind": "latlon", "lat": round(int(a) + int(b) / 60 + float(c) / 3600, 7),
                "lon": round(int(d) + int(e) / 60 + float(f) / 3600, 7)}
    en = re.search(r"(\d{5,7}(?:\.\d+)?)\s*m?E\b[\s;,/]*(\d{6,8}(?:\.\d+)?)\s*m?N\b", t)
    if en:
        return {"kind": "projected", "x": float(en.group(1)), "y": float(en.group(2))}
    xy = re.search(r"X[^0-9\-]{0,24}(-?\d{4,7}(?:\.\d+)?).{0,80}?Y[^0-9\-]{0,24}(-?\d{4,8}(?:\.\d+)?)", t, re.S)
    if xy:
        return {"kind": "projected", "x": float(xy.group(1)), "y": float(xy.group(2))}
    dec = re.findall(r"(-?\d{1,3}\.\d{3,})", t)
    if len(dec) >= 2:
        return {"kind": "latlon", "lat": float(dec[0]), "lon": float(dec[1])}
    return None


def validate(data, schema, document):
    """Schema, consistency and grounding checks. A borehole passes only with a position, consistent depths and every
    number found in the parsed document; otherwise it goes to manual review with its reasons."""
    import jsonschema
    schema_errors = [e.message for e in jsonschema.Draft202012Validator(schema).iter_errors(data)]
    printed = numbers_in(document)
    out = []
    for b in data.get("boreholes", []):
        flags, rec = [], dict(b)
        pos = parse_position(b.get("position_as_printed"))
        rec["position"] = pos
        if not pos:
            flags.append("no position that can be placed on the map")
        g = b.get("ground_level")
        layers = []
        for k, l in enumerate(b.get("layers", [])):
            base = l.get("base_depth")
            if base is None and l.get("base_level") is not None:
                if g is None:
                    flags.append(f"layer {k + 1}: base given as a level, but no ground level")
                else:
                    base = round(g - l["base_level"], 2)  # the arithmetic is done here, not by the model
            layers.append({**l, "base": base})
        rec["layers"] = layers
        bases = [l["base"] for l in layers]
        if not layers:
            flags.append("no layers")
        if any(v is None for v in bases):
            flags.append("a layer without a base depth")
        clean = [v for v in bases if v is not None]
        if any(b2 <= b1 for b1, b2 in zip(clean, clean[1:])):
            flags.append("layer bases do not increase down the log")
        for k in range(1, len(layers)):
            t, prev = layers[k].get("top_depth"), layers[k - 1]["base"]
            if t is not None and prev is not None and abs(t - prev) > 0.02:
                flags.append(f"gap or overlap between layers {k} and {k + 1}")
        fd = b.get("final_depth")
        if fd is not None and clean and fd + 0.02 < clean[-1]:
            flags.append("final depth above the base of the last layer")
        for s in b.get("spt", []):
            if fd is not None and s["depth"] > fd + 0.5:
                flags.append(f"SPT at {s['depth']} below the final depth")
            if s.get("n") is not None and not 0 <= s["n"] <= 300:
                flags.append(f"SPT N {s['n']} out of range")
        w = b.get("groundwater_depth")
        if w is not None and fd is not None and w > fd:
            flags.append("water level below the hole")
        # Grounding: every number the model gives must be printed in the parsed document.
        given = [("ground level", g), ("final depth", fd), ("water depth", w)]
        given += [(f"layer {k + 1} base", l.get("base_depth")) for k, l in enumerate(b.get("layers", []))]
        given += [(f"layer {k + 1} level", l.get("base_level")) for k, l in enumerate(b.get("layers", []))]
        given += [(f"SPT {k + 1} depth", s["depth"]) for k, s in enumerate(b.get("spt", []))]
        given += [(f"SPT {k + 1} N", s.get("n")) for k, s in enumerate(b.get("spt", [])) if s.get("n")]
        ungrounded = [name for name, v in given if v is not None and round(float(v), 4) not in printed]
        if ungrounded:
            flags.append(f"{len(ungrounded)} values not found in the document: " + ", ".join(ungrounded[:8]))
        rec["flags"] = flags
        rec["status"] = "validated" if not flags and not schema_errors else "review"
        out.append(rec)
    return {"schema_errors": schema_errors, "boreholes": out}


# ---------- scoring against the answer key (experiment only) ----------

COARSE = {"made_ground": "made_ground", "topsoil": "made_ground", "clay": "fines", "silt": "fines", "clay_or_silt": "fines",
          "sand": "sand", "gravel": "gravel", "cobbles_boulders": "gravel", "peat_organic": "organic", "rock": "rock",
          "volcanic_ash": "volcanic_ash", "coal": "coal", "no_recovery": "no_recovery", "other": "other"}


def score(validation, truth):
    norm = lambda s: re.sub(r"[\s\-_.()（）]", "", (s or "")).lower()
    bs = validation["boreholes"]
    b = next((x for x in bs if norm(x.get("borehole_id")) == norm(truth["id"])), bs[0] if bs else None)
    if b is None:
        return {"borehole_found": False}
    tol = 0.5 if truth["unit"] == "ft" else 0.1
    close = lambda a, t, d: a is not None and t is not None and abs(a - t) <= d
    pos, tp = b.get("position"), truth.get("position")
    if pos and tp and pos["kind"] == tp["kind"] == "latlon":
        pos_ok = abs(pos["lat"] - tp["lat"]) < 1e-4 and abs(pos["lon"] - tp["lon"]) < 1e-4
    elif pos and tp and pos["kind"] == tp["kind"] == "projected":
        pos_ok = abs(pos["x"] - tp["x"]) < 1 and abs(pos["y"] - tp["y"]) < 1
    else:
        pos_ok = False
    pb = [l["base"] for l in b["layers"] if l["base"] is not None]
    tb = [l[1] for l in truth["layers"]]
    hit = sum(any(abs(p - t) <= tol for p in pb) for t in tb)
    good = sum(any(abs(p - t) <= tol for t in tb) for p in pb)
    # Material by depth: the main material of the predicted layer at each 1 cm of the logged depth.
    right = total = 0
    for top, base, mat in truth["layers"]:
        z = top + 0.005
        while z < base:
            prev = 0.0
            pm = None
            for l in b["layers"]:
                if l["base"] is not None and prev <= z < l["base"]:
                    pm = COARSE.get(l["material"]); break
                prev = l["base"] if l["base"] is not None else prev
            total += 1; right += pm == COARSE.get(mat)
            z += 0.01
    spt_hit = sum(any(abs(s["depth"] - d) <= 0.2 * (3 if truth["unit"] == "ft" else 1) and s.get("n") == n for s in b.get("spt", []))
                  for d, n, _ in truth["spt"])
    return {"borehole_found": True, "id": b.get("borehole_id"), "id_right": norm(b.get("borehole_id")) == norm(truth["id"]),
            "position_right": pos_ok, "ground_right": close(b.get("ground_level"), truth.get("ground"), 0.05),
            "final_right": close(b.get("final_depth"), truth.get("final"), 0.05 if truth["unit"] == "m" else 0.5),
            "water_right": (b.get("groundwater_depth") is None) == (truth.get("water") is None) and
                           (truth.get("water") is None or close(b.get("groundwater_depth"), truth.get("water"), 0.1)),
            "boundaries": {"truth": len(tb), "read": len(pb), "found": hit, "correct": good},
            "material_by_depth": round(right / total, 3) if total else None,
            "spt": {"truth": len(truth["spt"]), "read": len(b.get("spt", [])), "right": spt_hit},
            "status": b["status"], "flags": b["flags"]}


# ---------- local entrypoint: cases, answer keys from git history, and the run ----------

def answer_key(case):
    """The case's borehole from the answer key in git history (bench/annotations at 0.31.0), or a local key file."""
    local = HERE.parent.parent / ".cache" / "docling-qwen" / "keys.json"
    if case["id"] in (json.loads(local.read_text()) if local.exists() else {}):
        return json.loads(local.read_text())[case["id"]]
    if not case.get("key"):
        return None
    a = json.loads(subprocess.run(["git", "show", f"f4c891c:bench/annotations/{case['key']}.json"], capture_output=True,
                                  text=True, check=True, cwd=HERE).stdout)
    b = next(x for x in a["boreholes"] if x["id"] == case["borehole"])
    p = b.get("position") or {}
    pos = ({"kind": "latlon", "lat": p["lat"], "lon": p["lon"]} if p.get("kind") == "latlon" else
           {"kind": "projected", "x": p["x"], "y": p["y"]} if p.get("kind") == "projected" else None)
    gw = (b.get("groundwater") or {}).get("readings") or []
    return {"id": b["id"], "unit": b.get("depth_unit", "m"), "position": pos,
            "ground": (b.get("ground_elevation") or {}).get("value"), "final": (b.get("final_depth") or {}).get("value"),
            "water": gw[0]["depth"] if gw else None,
            "layers": [[l["top"], l["base"], l["principal"]] for l in b["layers"]],
            "spt": [[s["depth"], s.get("n"), bool(s.get("refusal"))] for s in b.get("spt", [])]}


@APP.local_entrypoint()
def main(only: str = "", route: str = "docling"):
    """route: docling (Granite-Docling v2 + Qwen) or ocr (the PDF's text or PP-OCRv6, then Qwen). One at a time."""
    cases = json.loads((HERE / "sources.json").read_text())["cases"]
    if only:
        cases = [c for c in cases if c["id"] in only.split(",")]
    keys = {c["id"]: answer_key(c) for c in cases}
    print("fetched:", json.dumps(fetch.remote(cases), indent=1))
    pipe = Pipeline() if route == "docling" else OcrPipeline()
    calls = [pipe.run.spawn(c, keys[c["id"]]) for c in cases]  # one container, cases in turn
    results = []
    for c, call in zip(cases, calls):
        try:
            results.append(call.get())
        except Exception as e:
            results.append({"id": c["id"], "error": f"{type(e).__name__}: {e}"})
    out = HERE.parent.parent / ".cache" / "docling-qwen"
    out.mkdir(parents=True, exist_ok=True)
    path = out / f"results-{route}-{time.strftime('%Y%m%d-%H%M%S')}.json"
    path.write_text(json.dumps(results, ensure_ascii=False, indent=1))
    print("saved", path)
    for r in results:
        s = r.get("score") or {}
        print(f"\n== {r['id']}: {r.get('error') or ''}")
        for p in r.get("parse", []):
            print("   page", json.dumps(p, ensure_ascii=False))
        if "extract" in r:
            print("   extract:", r["extract"])
        if s:
            print("   score:", json.dumps(s, ensure_ascii=False)[:900])
