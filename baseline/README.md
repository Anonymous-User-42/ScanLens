# ScanLens Python baseline (v1.1.0)

Archived server-side implementation for comparison with the browser-based ScanLens V3. The FastAPI server processes images using OpenCV, TensorFlow/docTR and ZXing-C++. This folder is independent of the current application; its dependencies are not required by V3.

## Setup

From this folder, use Python 3.11 and an isolated environment:

```sh
uv venv --python 3.11
source .venv/bin/activate
uv pip install -r requirements.txt
uv pip check
python verify_install.py
python main.py
```

Open <http://localhost:8000>. First-time inference downloads pretrained weights. Use `python verify_install.py` to validate actual OCR and code decoding. To run the sample evaluation, use `python evaluate.py`; results are generated from actual execution. For the unit suite, install `requirements-test.txt` and run `python -m pytest -q`.

## Components

`main.py` serves the API and PWA; `scanner.py` coordinates recognition; `preprocessing.py` implements image enhancement; `ocr.py` loads docTR; `evaluate.py` measures error rates and latency. `samples/` contains synthetic test images and ground truth.

This baseline uses CPU inference and transmits frames to the local server. Keep it separate from current device-side experiments. Historical limitations include slow CPU OCR and recognition errors. Do not compare cold startup with warm inference.
