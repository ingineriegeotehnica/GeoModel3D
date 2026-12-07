# Experiment: Granite-Docling v2 + Qwen3.5 0.8B, without a separate OCR stage

Can a document model and a small language model read borehole logs of any layout into a fixed format, with no OCR
stage and no rules written for each layout? This experiment tries it on public logs that print each borehole's
position, so that every borehole read could be shown where it is.

```
PDF page image (144 dpi)
  ─► Granite-Docling v2 500M: text, tables and reading order as DocLang (page images only: no OCR, no PDF text)
  ─► docling-core: a DoclingDocument (tables, text blocks, hierarchy), exported as Markdown
  ─► Qwen3.5 0.8B, its decoding constrained by xgrammar to schema.json: the boreholes, every value as printed
  ─► automated validation: schema, depths, positions, and every number checked against the parsed document
  ─► validated records, or the flagged ones for manual review
```

A second route reads the characters the way the app does, and gives Qwen the same job:

```
PDF page ─► the PDF's own text (born-digital), or PP-OCRv6 small at 150 dpi (scans), as the app reads them
  ─► the lines laid out as on the page (monospaced text)
  ─► Qwen3.5 0.8B, constrained to schema.json ─► the same validation ─► validated records or review
```

The OCR is a port of `src/docread/ocr.ts` and the reading loop of `ocr.worker.ts`: the same pinned model files, the
same detection and recognition steps. Both of its models already run in the browser, so this is the route the app
could take on WebGPU. Granite-Docling v2 and docling-core have no browser build yet.

Nothing in the app changes. Everything runs on Modal: the PDFs are downloaded from their publishers into the Volume
`geomodel3d-docling`, and so are the models from Hugging Face. Only the extracted records, checks, scores and
timings come back.

## Files

| File | What it is |
|---|---|
| `pipeline.py` | The Modal app: `fetch` (public PDFs into the Volume); `Pipeline.run` (Granite-Docling route) and `OcrPipeline.run` (text layer or PP-OCRv6 route): parse, extract, validate, score, on one L40S GPU |
| `schema.json` | The format the extraction must follow: boreholes with ID, unit, position and coordinate system as printed, ground level, final depth, water, layers, SPT |
| `sources.json` | The test logs: publisher URL, pages, licence and attribution, and how each prints its position |

## The test logs

Each prints its borehole's position, and each comes from a publisher under an open licence (see `sources.json`).
Logs without a printed position were left out (the USGS OFR 90-90 logs, the Hirosaki school, Ringo and City Hall
logs).

| Case | Layout | Position printed as |
|---|---|---|
| TMR BH-CC-01 | English, born-digital, boundaries as reduced levels, two sheets | Easting and northing, MGA zone 56 |
| DOV GEO-69/355-A | Dutch, generated report | X and Y, Belgian Lambert 72 |
| Tochigi B-2 | Japanese JACIC form, born-digital | Latitude and longitude (degrees, minutes, seconds) |
| Hirosaki 龍ヶ平 1工区 B-1 | Japanese JACIC form, scan | Latitude and longitude |
| Noshiro No.1 | Japanese JACIC form, two sheets | Latitude and longitude |

## The model's job and the code's job

- **The model copies; the code calculates.** Positions and coordinate systems are copied as printed, and the
  validator turns them into latitude and longitude or into a projected pair. A boundary given only as a reduced level
  goes in `base_level`, and the validator computes its depth from the ground level.
- **Constrained decoding** guarantees that the output follows `schema.json`: valid JSON, the right fields and types,
  materials from a fixed list.
- **Validation** sends a borehole to manual review when:
  - it has no position that can be placed;
  - its depths do not increase, or its layers leave gaps;
  - its final depth is above its last layer;
  - an SPT test or the water level lies outside the hole;
  - a number it gives is not printed in the parsed document.

## Run

```sh
~/.venvs/modal-cli/bin/modal run --detach experiments/docling-qwen/pipeline.py                 # Granite-Docling v2 + Qwen
~/.venvs/modal-cli/bin/modal run --detach experiments/docling-qwen/pipeline.py --route ocr     # text layer / PP-OCRv6 + Qwen
~/.venvs/modal-cli/bin/modal run --detach experiments/docling-qwen/pipeline.py --only jp-tochigi-b2
```

- **Answer keys.** The answer keys are not in this repository: they were removed with the report-derived files in
  0.31.4. For scoring, the local entrypoint reads them from git history (`bench/annotations` at 0.31.0), plus a
  git-ignored `.cache/docling-qwen/keys.json` for the TMR log, and sends them with the call.
- **Results.** Results are saved on the Volume (`out/<case>/`: DocLang, Markdown and DoclingDocument JSON per page,
  extraction and result) and locally in the git-ignored `.cache/docling-qwen/`.

## First results (2026-12-07, five cases, Qwen not fine-tuned)

Both routes on one L40S. Counts are over the five cases; the per-case results stay on the Volume and in the git-ignored
`.cache/docling-qwen/`.

| | Granite-Docling v2 + Qwen | PDF text / PP-OCRv6 + Qwen |
|---|---|---|
| Borehole name right | 3 of 5 | 3 of 5 |
| Position right (parsed from the text Qwen copied) | 2 of 5 | **5 of 5** |
| Ground level / final depth right | 2 / 3 of 5 | 3 / 3 of 5 |
| Layer boundaries found | 13 of 41 | 13 of 41 |
| SPT tests right | 0 of 61 | 0 of 61 |
| Records passed as validated | 0 (all 5 sent to review) | 0 (all 5 sent to review) |
| Reading the pages | 14–53 s per case on the GPU | under 1 s (PDF text); 3 s for the scan (PP-OCRv6, CPU) |
| Qwen extraction | 180–300 s per case; every run stopped at the 8,000-token limit | the same |

- **Qwen 0.8B without fine-tuning is the bottleneck in both routes.** Given the page's exact text, it still put values
  in the wrong fields, gave layers equal tops and bases, invented SPT results and repeated itself up to the limit.
- **Constrained decoding kept every output valid against the schema, but valid is not right.** The validation caught
  every wrong record.
- **Markdown tables lose a log's depth scale.** Boundaries are positions on the scale, and Docling put the reduced levels
  in the depth column. On born-digital pages, reading pixels also misread text the PDF already holds, and on one dense
  Japanese form most of the page was lost.
- **Next:**
  - restrict values to what the page prints (a schema built for each document, or line references);
  - tighten the schema with physical limits;
  - fine-tune Qwen (see the plan in PR #54).
