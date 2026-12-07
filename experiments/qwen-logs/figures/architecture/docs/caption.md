# Caption

**Kilic-Eye reads a borehole log into one fixed JSON schema: a fine-tuned Qwen3.5-0.8B network proposes every token,
a schema mask lets only schema-valid tokens through, and validation checks the result against the page.**

Key ideas, most important first:
- Constrained decoding is part of Kilic-Eye: at every step the scores of tokens that would break `schema.json` are set
  to −∞ before a token is chosen, so the output is always valid JSON in the schema.
- Valid is not the same as right, so every borehole is then checked against the page before it is used.
- The network is the hybrid Qwen3.5 design: three linear-attention layers to one full-attention layer, six times.
- Kilic-Eye reads borehole logs only: a document that is not a log gets an empty list.

**a, Reading a log.** A log page is read through its PDF text layer, or by PP-OCRv6 when the page is a scan, and the
text is laid out as it is on the page. Kilic-Eye writes the boreholes as JSON in the schema (borehole id, position as
printed and its coordinate system, ground level, final depth, water level, layers with material classes, SPT tests).
Validation checks that every number is printed on the page, that depths increase down the log without gaps, and that
the position can be placed on a map; a borehole that passes goes to GeoModel3D for the 3-D ground model, and any flag
sends it to manual review (in-browser integration with the GeoModel3D app is planned; today the model runs in Python).
Kilic-Eye was also trained on invoices, letters, code and pages carrying injected instructions, whose answer is
`{"boreholes": []}`. The page text and JSON shown are an illustrative synthetic log.

**b, Inside Kilic-Eye.** Qwen3.5-0.8B: token embedding (248,320 × 1,024), 24 decoder layers in six groups of three
Gated DeltaNet layers (linear attention with a recurrent state; 16 heads × 128, causal convolution of width 4) and one
Gated Attention layer (8 query / 2 key-value heads × 256, rotary positions, sigmoid output gate), each followed by a
SwiGLU feed-forward network (1,024 → 3,584 → 1,024); every block is wrapped in RMSNorm and a residual connection (not
drawn). A final RMSNorm and the language-model head, whose weights are tied to the embedding, give one score per
vocabulary entry. Fine-tuning trained all 752 M language-model parameters (full supervised fine-tuning, loss on the
answer only); the 101 M-parameter vision encoder is frozen and not used, because Kilic-Eye reads the page text. The
model's multi-token-prediction layer is not used.

**c, Constrained decoding.** One decoding step after `"depth_unit": "`. The schema allows only `m` or `ft` there, so
the mask (xgrammar, compiled from `schema.json`) blocks `metres` and `M`; the highest-scoring allowed token is chosen
(greedy decoding), appended to the text, and the model runs again until the JSON closes. The candidate tokens are
illustrative; the tokenizer's real pieces are not shown.
