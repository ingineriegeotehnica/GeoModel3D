"""Kilic-Eye playground (Hugging Face Space): drop a PDF of borehole logs and see what Kilic-Eye 0.8B reads.

Each page is read through its own text, or PP-OCRv6 for a scan. A page that shows no sign of a borehole log is skipped
and said so. Kilic-Eye writes the boreholes as JSON, its decoding constrained to the schema, and every record is
validated: values not printed on the page, depths that do not increase, a position that cannot be placed are flagged.
"""
import json
import os
import re
import tempfile
import time

import gradio as gr
import pypdfium2 as pdfium
import numpy as np
import torch
import xgrammar as xgr
from huggingface_hub import hf_hub_download
from transformers import AutoModelForImageTextToText, AutoProcessor

import common

try:  # ZeroGPU when the Space has it; plain CPU or GPU otherwise
    import spaces
    gpu = spaces.GPU(duration=180)
except Exception:  # noqa: BLE001
    gpu = lambda f: f

REPO = os.environ.get("KILIC_EYE_REPO", "TUSTResearcher/Kilic-Eye-0.8B")
MAX_PAGES, MAX_MB = 6, 25
GITHUB, APP_URL = "https://github.com/kilickursat/GeoModel3D", "https://kilickursat.github.io/GeoModel3D/"
INTRO = "Document text (from the PDF's text or OCR; each line placed where it is on the page)"

schema = json.load(open(hf_hub_download(REPO, "schema.json")))
processor = AutoProcessor.from_pretrained(REPO)
device = "cuda" if torch.cuda.is_available() or os.environ.get("SPACES_ZERO_GPU") else "cpu"
model = AutoModelForImageTextToText.from_pretrained(REPO, dtype=torch.bfloat16 if device == "cuda" else torch.float32).to(device)
info = xgr.TokenizerInfo.from_huggingface(processor.tokenizer, vocab_size=model.get_output_embeddings().weight.shape[0])
grammar = xgr.GrammarCompiler(info).compile_json_schema(json.dumps(schema))
ocr = common.PPOCRv6()

# A page must show signs of a borehole log before the model reads it: a log's title or headings, in any of the
# languages Kilic-Eye was trained on, with numbers on the page.
LOG_WORDS = re.compile(r"bore ?hole|boring|log of|drill ?hole|sondaj|柱状図|ボーリング|boorbeschrijving|boorstaat|boring:|"
                       r"forage|bohrprofil|\bSPT\b|N値|depth|derinlik|diepte|深度|標尺|soil description|zemin tanımı|beschrijving", re.I)


def looks_like_log(text):
    return bool(LOG_WORDS.search(text)) and len(re.findall(r"\d+[.,]\d+", text)) >= 5


@gpu
def extract(document):
    return common.qwen_extract(torch, processor, model, grammar, INTRO, document, max_new_tokens=6000)


def read(pdf_file, first_page, progress=gr.Progress()):
    if pdf_file is None:
        return "Drop a PDF first.", None, None, None, None
    if os.path.getsize(pdf_file) > MAX_MB * 1e6:
        return f"The file is over {MAX_MB} MB.", None, None, None, None
    pdf = pdfium.PdfDocument(pdf_file)
    first = max(1, int(first_page or 1)); last = min(len(pdf), first + MAX_PAGES - 1)
    texts, notes = [], []
    for n in range(first, last + 1):
        progress((n - first) / (last - first + 1), desc=f"Reading page {n}")
        page = pdf[n - 1]
        scale = min(common.READ_DPI / 72, (common.MAX_READ_PIXELS / (page.get_width() * page.get_height())) ** 0.5)
        lines = common.text_layer_lines(page, scale); src = "PDF text"
        if sum(len(l["text"]) for l in lines) < 30:
            img = np.ascontiguousarray(np.asarray(page.render(scale=scale).to_pil().convert("RGB")))
            lines, src = ocr.read(img), "OCR (PP-OCRv6)"
        text = common.layout_text(lines, page.get_width() * scale)
        if not looks_like_log(text):
            notes.append(f"Page {n}: no sign of a borehole log ({src}); skipped.")
            continue
        notes.append(f"Page {n}: read from {src}.")
        texts.append(f"--- page {n} ---\n{text}")
    if not texts:
        return "\n".join(notes + ["No borehole log found: Kilic-Eye reads geotechnical borehole logs only."]), None, None, None, None
    document = "\n\n".join(texts)
    progress(0.9, desc="Kilic-Eye is reading the logs")
    t0 = time.time()
    raw, _, _ = extract(document)
    data = json.loads(raw)
    checked = common.validate(data, schema, document)
    notes.append(f"Kilic-Eye: {len(data['boreholes'])} borehole(s) in {time.time() - t0:.0f} s.")
    header, layers, tests = [], [], []
    for b in checked["boreholes"]:
        pos = b.get("position") or {}
        where = (f"{pos['lat']:.6f}, {pos['lon']:.6f}" if pos.get("kind") == "latlon" else
                 f"{pos['x']:.2f}, {pos['y']:.2f}" if pos.get("kind") == "projected" else "—")
        header.append([b.get("borehole_id"), b.get("position_as_printed") or "—", b.get("coordinate_system_as_printed") or "—", where,
                       b.get("ground_level"), b.get("final_depth"), b.get("groundwater_depth"),
                       "✅ validated" if b["status"] == "validated" else "⚠️ review: " + "; ".join(b["flags"][:4])])
        for l in b["layers"]:
            layers.append([b.get("borehole_id"), l.get("top_depth"), l.get("base"), l.get("material"), l.get("description")])
        for s in b.get("spt", []):
            tests.append([b.get("borehole_id"), s["depth"], s.get("n"), "yes" if s["refusal"] else ""])
    out = tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8")
    json.dump(checked, out, ensure_ascii=False, indent=1); out.close()
    return "\n".join(notes), header, layers, tests, out.name


with gr.Blocks(title="Kilic-Eye — borehole log reader", theme=gr.themes.Soft()) as demo:
    gr.Markdown(f"""# 🪨 Kilic-Eye 0.8B — borehole log reader
Drop a PDF of **geotechnical borehole logs** (boring logs) and see the boreholes Kilic-Eye reads:
- the borehole name, its coordinates and their system, ground level and final depth;
- the soil and rock layers, the SPT N values and the water level.

Every record is checked against the page, and anything doubtful is flagged for review.

[Model card](https://huggingface.co/{REPO}) · [GeoModel3D on GitHub]({GITHUB}) · [GeoModel3D app]({APP_URL})

> **Privacy:** files you drop here are processed on Hugging Face's servers and are not kept. Do not drop confidential
> reports here. For those, use [GeoModel3D in your browser]({APP_URL}), where documents never leave your device.
> Kilic-Eye reads borehole logs only; other documents are skipped.""")
    with gr.Row():
        pdf_in = gr.File(label="Borehole log PDF", file_types=[".pdf"], type="filepath")
        with gr.Column():
            first = gr.Number(value=1, precision=0, label=f"First page (up to {MAX_PAGES} pages are read)")
            go = gr.Button("Read the logs", variant="primary")
    notes = gr.Textbox(label="What was read", lines=4)
    head = gr.Dataframe(headers=["Borehole", "Position as printed", "Coordinate system", "Position (parsed)", "Ground level",
                                 "Final depth", "Water depth", "Validation"], label="Boreholes", wrap=True)
    lays = gr.Dataframe(headers=["Borehole", "Top", "Base", "Material", "Description"], label="Layers", wrap=True)
    spt = gr.Dataframe(headers=["Borehole", "Depth", "N", "Refusal"], label="SPT tests")
    js = gr.File(label="Validated JSON")
    go.click(read, [pdf_in, first], [notes, head, lays, spt, js])

if __name__ == "__main__":
    demo.queue(max_size=8).launch()
