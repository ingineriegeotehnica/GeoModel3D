# Facts: every label and number on the figure, with its source

Sources:
- **[tree]** Qwen/Qwen3.5-0.8B built from its config on Modal (meta device, transformers 5.26.0, 2026-12-07): module
  tree, `Qwen3_5DecoderLayer.forward`, `Qwen3_5GatedDeltaNet.forward`, `Qwen3_5Attention.forward`, `Qwen3_5MLP.forward`,
  parameter counts.
- **[cfg]** the same config's text_config values (printed in the same log).
- **[xgr]** xgrammar 0.2.9 `xgrammar.contrib.hf.LogitsProcessor.__call__` source (Modal, 2026-12-07): accepts the last
  token, fills the next-token bitmask from the grammar matcher, applies the bitmask to the logits (masked tokens to −∞).
- **[code]** experiments/qwen-logs: `common.qwen_extract` (greedy, `do_sample=False`, xgrammar processor on
  `schema.json`), `common.validate`, `app.train` (visual parameters frozen, the rest trained), `synth.py`.
- **[schema]** experiments/docling-qwen/schema.json.

## Panel a: Reading a log
| On the figure | Fact | Source |
|---|---|---|
| "Log page" | the input is a PDF page of a borehole log | [code] Reader, Space |
| "PDF text or PP-OCRv6" | text layer first; PP-OCRv6 small when the page has under 30 characters of text | [code] Reader `text_layer_lines` / `PPOCRv6` |
| "Page text" + 3 mono lines "BH-3  GL 12.40 m", "1.20  Soft CLAY", "4.50  Dense SAND" | text laid out as on the page (`layout_text`); the lines are an illustrative synthetic log, not a real report | [code] `layout_text`; values invented for the figure |
| "Kilic-Eye 0.8B" | fine-tuned Qwen3.5-0.8B | [code] train |
| JSON lines `"borehole_id": "BH-3"`, `"depth_unit": "m"`, `"base_depth": 1.2`, `"material": "clay"` | keys and enum values of the schema; values match the page text above | [schema] |
| "Validation", "numbers on page", "depths in order", "position on map" | grounding (every number printed in the document), bases increase / no gaps / final depth, `parse_position` | [code] `validate` |
| "GeoModel3D", "3-D model" | validated boreholes go to the app | GeoModel3D model-reader plan (PR #54) |
| "Manual", "review" | a borehole with any flag gets status "review" | [code] `validate` |
| "Other document" → `{"boreholes": []}` | off-topic pages and pages with injected instructions are trained to give an empty list | [code] `synth.off_topic`, `render_guard` |

## Panel b: Inside Kilic-Eye
| On the figure | Fact | Source |
|---|---|---|
| "Token embedding", "248,320 × 1,024" | `embed_tokens: Embedding(248320, 1024)` | [tree] |
| "6×" outer frame, "3×" inner frame | layer_types = 6 × (linear, linear, linear, full); 24 layers | [cfg] |
| "Gated DeltaNet", "linear attention" | `linear_attn: Qwen3_5GatedDeltaNet` (causal conv1d k=4, gated delta rule with a recurrent state, 16 heads × 128) | [tree] |
| "Gated Attention", "full attention" | `self_attn: Qwen3_5Attention`, 8 Q / 2 KV heads × 256, RoPE, output × sigmoid(gate) | [tree] |
| "FFN", "SwiGLU" | `down(silu(gate(x)) * up(x))`, 1,024 → 3,584 → 1,024 | [tree] |
| residual ⊕ around each block, "RMSNorm" | pre-norm: x + mixer(RMSNorm(x)); x + MLP(RMSNorm(x)) | [tree] DecoderLayer.forward |
| "RMSNorm" (final) | `language_model.norm` | [tree] |
| "LM head", "tied" | `lm_head: Linear(1024, 248320)`; `lm_head.weight is embed_tokens.weight` = True | [tree] |
| "Vision encoder", "not used", lock = "frozen" | `visual` 12 blocks × 768; frozen in training (`requires_grad=False`); the reader passes text only | [tree], [code] train, qwen_extract |
| flame = "fine-tuned" | all language-model parameters trained (752,393,024 incl. the tied embedding) | [tree], [code] train |
| "1,024" on the residual stream | hidden_size 1024 | [cfg] |

## Panel c: One decoding step
| On the figure | Fact | Source |
|---|---|---|
| "Logits" | one score per vocabulary entry (248,320) | [tree] lm_head |
| "Constrained decoding", "Schema mask", "schema.json" | xgrammar grammar compiled from schema.json; bitmask of allowed next tokens; masked logits −∞ | [xgr], [code] |
| "Text so far" + context `"depth_unit": "` and `"enum": ["m","ft"]` | `depth_unit: {"enum": ["m", "ft"]}` | [schema] |
| candidate tokens `metres`, `m`, `ft`, `M` | illustrative; real tokenisation not shown (caption says so) | figure choice |
| "blocked −∞" / "allowed" | bitmask applied to the scores | [xgr] |
| "highest allowed" | greedy decoding (`do_sample=False`) = arg max of the masked scores | [code] qwen_extract |
| "append, next step" | autoregressive loop until the grammar terminates | [xgr] `is_terminated`, generate |

## Other strings on the figure
| On the figure | Fact | Source |
|---|---|---|
| "tied weights" | `lm_head.weight is embed_tokens.weight` = True | [tree] |
| "fine-tuned", "frozen" | badge key: trained / `requires_grad=False` | [code] train |
| "6×", "3×" | the 24-layer pattern | [cfg] layer_types |
| "−∞", "highest allowed" | masked logits; greedy pick | [xgr], [code] |
| "append, next step" | the chosen token is appended and the model runs again | generate |
| "Other document", `{"boreholes": []}` | guard training data answer | [code] synth.py |
| "Reading a log", "Inside Kilic-Eye" | panel headings | figure |
