---
title: Kilic-Eye Borehole Log Reader
emoji: 🪨
colorFrom: blue
colorTo: gray
sdk: gradio
app_file: app.py
suggested_hardware: cpu-basic
pinned: true
license: apache-2.0
models:
- TUSTResearcher/Kilic-Eye-0.8B
short_description: Read geotechnical borehole logs from PDFs into JSON
tags:
- geotechnical-engineering
- borehole-log
- geology
- document-ai
- information-extraction
- ocr
---

# Kilic-Eye playground

Drop a PDF of geotechnical **borehole logs**. [Kilic-Eye 0.8B](https://huggingface.co/TUSTResearcher/Kilic-Eye-0.8B)
reads the boreholes into structured JSON: name, coordinates, ground level, final depth, layers, SPT N values and
water level. Every record is validated against the page.

- **Reading:** born-digital pages are read from their own text, and scans with
  [PP-OCRv6](https://huggingface.co/PaddlePaddle/PP-OCRv6_small_rec_onnx).
- **Skipped pages:** pages that are not borehole logs are skipped.
- **A showcase on a free CPU:** one page per reading, 2–6 minutes per log page, and ready-made examples that
  open at once. To build 3-D ground models from your own reports, use
  [GeoModel3D](https://kilickursat.github.io/GeoModel3D/).
- **Privacy:** files are processed on Hugging Face's servers and not kept. For confidential reports, use
  [GeoModel3D](https://kilickursat.github.io/GeoModel3D/) in your browser, where documents never leave the device.

Part of [GeoModel3D](https://github.com/kilickursat/GeoModel3D) by Kursat Kilic.
