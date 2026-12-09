from pathlib import Path
import importlib.util
import sys
import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import main
from preprocessing import MODES, preprocess
from scanner import Scanner, decode_image, decode_codes
from evaluate import error_rates

ROOT = Path(__file__).resolve().parents[1]
client = TestClient(main.app)


@pytest.mark.parametrize("method", MODES)
def test_preprocessing(method):
    image = decode_image((ROOT / "samples/text.png").read_bytes())
    original = image.copy()
    output = preprocess(image, method)
    assert output.shape == image.shape and output.dtype == np.uint8
    assert np.array_equal(image, original)
    if method == "original":
        assert np.array_equal(output, original)
    if method == "threshold":
        assert set(np.unique(output)) <= {0, 255}


def test_pwa_and_health():
    for path in ["/", "/sw.js", "/static/app.js", "/static/style.css", "/static/manifest.webmanifest", "/static/icons/icon-192.png", "/static/icons/icon-512.png"]:
        assert client.get(path).status_code == 200
    assert client.get("/api/health").json()["status"] == "ok"


def test_qr_api():
    data = (ROOT / "samples/qr.png").read_bytes()
    response = client.post("/api/scan?mode=codes&method=original", content=data)
    assert response.status_code == 200, response.text
    result = response.json()
    assert any(code["text"] == "CPS843-QR-TEST" for code in result["codes"])
    assert result["preview"].startswith("data:image/jpeg;base64,")
    assert result["timing"]["ocr_ms"] is None
    assert response.headers["cache-control"] == "no-store"


def test_invalid_image():
    assert client.post("/api/scan?mode=codes", content=b"invalid").status_code == 400
    assert client.post("/api/scan?mode=codes&method=wrong", content=b"x").status_code == 400
    assert client.post("/api/scan?mode=unknown", content=b"x").status_code == 422
    assert client.post("/api/scan?mode=codes", content=b"x" * (10*1024*1024+1)).status_code == 413


def test_busy():
    with main.scan_lock:
        assert client.post("/api/scan?mode=codes", content=b"x").status_code == 429


def test_mock_ocr_api(monkeypatch):
    # Test the web contract without downloading model weights. Not an OCR accuracy test.
    class FakeOCR:
        model = None
        def load(self):
            self.model = True
        def recognize(self, image):
            return "TEST", [{"text": "TEST", "confidence": .9, "box": [.1,.2,.3,.4]}]
    monkeypatch.setattr(main, "scanner", Scanner(FakeOCR()))
    response = client.post("/api/scan?mode=text&method=clahe", content=(ROOT / "samples/text.png").read_bytes())
    assert response.status_code == 200
    assert response.json()["text"] == "TEST"
    assert response.json()["words"][0]["box"] == [.1,.2,.3,.4]
    assert response.json()["timing"]["ocr_ms"] is not None


def test_error_rates():
    assert error_rates("one two", "one two") == (0,0)
    assert error_rates("abc", "abd") == (1/3,1)


@pytest.mark.skipif(importlib.util.find_spec("zxingcpp") is None, reason="ZXing-C++ not installed")
def test_real_barcode():
    codes, decoder = decode_codes(decode_image((ROOT / "samples/barcode.png").read_bytes()))
    assert decoder == "ZXing-C++"
    assert any(code["text"] == "5901234123457" for code in codes)


@pytest.mark.skipif(not all(importlib.util.find_spec(m) for m in ("tensorflow", "doctr")), reason="TensorFlow/docTR not installed")
def test_real_ocr():
    result, _ = Scanner().scan(decode_image((ROOT / "samples/text.png").read_bytes()), "text", "original")
    assert "COMPUTER" in result["text"].upper(), result["text"]
    assert result["words"]


def test_missing_ocr_dependency_is_reported(monkeypatch):
    class BrokenOCR:
        model = None
        def load(self):
            raise ModuleNotFoundError("No module named 'tf2onnx'", name='tf2onnx')
    monkeypatch.setattr(main, 'scanner', Scanner(BrokenOCR()))
    response = client.post('/api/scan?mode=both', content=(ROOT / 'samples/text.png').read_bytes())
    assert response.status_code == 503
    assert 'tf2onnx' in response.json()['detail']
    # A failed OCR request must not keep the lock held.
    response = client.post('/api/scan?mode=codes', content=(ROOT / 'samples/qr.png').read_bytes())
    assert response.status_code == 200
    assert any(code['text'] == 'CPS843-QR-TEST' for code in response.json()['codes'])
