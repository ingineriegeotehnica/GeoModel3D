"""Kilic-Eye 0.8B quick start: one log page's text in, its boreholes out as JSON, decoding constrained to schema.json.

    pip install "transformers>=5.23.0" torch xgrammar huggingface_hub
    python example.py page.txt

page.txt: the page's text laid out as on the page (from the PDF's text layer, or OCR for a scan). GeoModel3D builds it
with the code in https://github.com/kilickursat/GeoModel3D (experiments/qwen-logs/common.py, layout_text).
"""
import json
import sys

import torch
import xgrammar as xgr
from huggingface_hub import hf_hub_download
from transformers import AutoModelForImageTextToText, AutoProcessor

REPO = "TUSTResearcher/Kilic-Eye-0.8B"
SYSTEM = open(hf_hub_download(REPO, "system_prompt.txt")).read()
schema = json.load(open(hf_hub_download(REPO, "schema.json")))

processor = AutoProcessor.from_pretrained(REPO)
device = "cuda" if torch.cuda.is_available() else "cpu"
model = AutoModelForImageTextToText.from_pretrained(REPO, dtype=torch.bfloat16 if device == "cuda" else torch.float32).to(device)

info = xgr.TokenizerInfo.from_huggingface(processor.tokenizer, vocab_size=model.get_output_embeddings().weight.shape[0])
grammar = xgr.GrammarCompiler(info).compile_json_schema(json.dumps(schema))

page_text = open(sys.argv[1], encoding="utf-8").read() if len(sys.argv) > 1 else sys.stdin.read()
messages = [{"role": "system", "content": [{"type": "text", "text": SYSTEM}]},
            {"role": "user", "content": [{"type": "text", "text":
                "Document text (from the PDF's text or OCR; each line placed where it is on the page):\n\n"
                + page_text + "\n\nReturn the boreholes as JSON."}]}]
inputs = processor.apply_chat_template(messages, add_generation_prompt=True, tokenize=True, return_dict=True,
                                       return_tensors="pt", enable_thinking=False).to(device)
with torch.inference_mode():
    out = model.generate(**inputs, max_new_tokens=6000, do_sample=False,
                         logits_processor=[xgr.contrib.hf.LogitsProcessor(grammar)],
                         eos_token_id=model.generation_config.eos_token_id)   # <|im_end|> and <|endoftext|>
answer = json.loads(processor.decode(out[0, inputs["input_ids"].shape[1]:], skip_special_tokens=True))
print(json.dumps(answer, ensure_ascii=False, indent=2))
