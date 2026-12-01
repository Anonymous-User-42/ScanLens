"""Shared scan pipeline used by the web API and the evaluation script."""
import base64
import io
import time
import cv2
import numpy as np
from PIL import Image, ImageOps
from preprocessing import preprocess
from ocr import OCREngine

MAX_BYTES = 10 * 1024 * 1024
MAX_PIXELS = 20_000_000
MAX_SIDE = 1600


def decode_image(data):
    """Decode uploaded bytes, honor EXIF orientation, and limit image size."""
    if not data or len(data) > MAX_BYTES:
        raise ValueError("Image must be between 1 byte and 10 MB.")
    try:
        with Image.open(io.BytesIO(data)) as source:
            if source.width * source.height > MAX_PIXELS:
                raise ValueError("Image exceeds 20 megapixels.")
            image = ImageOps.exif_transpose(source).convert("RGB")
            image.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)
            return cv2.cvtColor(np.asarray(image), cv2.COLOR_RGB2BGR)
    except (OSError, Image.DecompressionBombError) as exc:
        raise ValueError("Invalid or unsupported image. Try JPEG or PNG.") from exc


def decode_codes(image):
    """ZXing-C++ handles QR and linear barcodes; QR-only fallback is explicit."""
    height, width = image.shape[:2]
    try:
        import zxingcpp
    except ImportError:
        # Useful for testing without the optional native dependency.
        ok, texts, points, _ = cv2.QRCodeDetector().detectAndDecodeMulti(image)
        codes = []
        if ok:
            for text, corners in zip(texts, points):
                if text:
                    codes.append({"text": text, "format": "QR Code",
                                  "points": [[float(x / width), float(y / height)] for x, y in corners]})
        return codes, "OpenCV (QR only; install zxing-cpp for barcodes)"

    codes = []
    for code in zxingcpp.read_barcodes(image):
        pos = code.position
        corners = (pos.top_left, pos.top_right, pos.bottom_right, pos.bottom_left)
        codes.append({"text": code.text, "format": str(code.format),
                      "points": [[p.x / width, p.y / height] for p in corners]})
    return codes, "ZXing-C++"


class Scanner:
    def __init__(self, ocr=None):
        self.ocr = ocr if ocr is not None else OCREngine()

    def scan(self, image, mode="both", method="original"):
        start = time.perf_counter()
        enhanced = preprocess(image, method)
        preprocessing_ms = (time.perf_counter() - start) * 1000
        text, words, codes = "", [], []
        ocr_ms, code_ms = None, None
        decoder = None
        if mode in ("text", "both"):
            # Keep model loading outside inference timing (first request may take longer).
            self.ocr.load()
            tick = time.perf_counter()
            text, words = self.ocr.recognize(enhanced)
            ocr_ms = (time.perf_counter() - tick) * 1000
        if mode in ("codes", "both"):
            tick = time.perf_counter()
            codes, decoder = decode_codes(enhanced)
            code_ms = (time.perf_counter() - tick) * 1000
        return {"text": text, "words": words, "codes": codes, "decoder": decoder,
                "method": method, "mode": mode,
                "timing": {"preprocessing_ms": round(preprocessing_ms, 2),
                           "ocr_ms": None if ocr_ms is None else round(ocr_ms, 2),
                           "code_ms": None if code_ms is None else round(code_ms, 2),
                           "total_ms": round((time.perf_counter() - start) * 1000, 2)}}, enhanced


def annotate(image, result):
    """Draw detection boxes on the exact image submitted to recognition."""
    output = image.copy()
    h, w = output.shape[:2]
    for word in result["words"]:
        x1, y1, x2, y2 = word["box"]
        cv2.rectangle(output, (int(x1*w), int(y1*h)), (int(x2*w), int(y2*h)), (0, 160, 0), 2)
    for code in result["codes"]:
        points = np.array([[int(x*w), int(y*h)] for x, y in code["points"]], dtype=np.int32)
        cv2.polylines(output, [points], True, (255, 100, 0), 3)
    return output


def encode_preview(image):
    ok, encoded = cv2.imencode(".jpg", image, [cv2.IMWRITE_JPEG_QUALITY, 85])
    if not ok:
        raise RuntimeError("Unable to encode preview.")
    return "data:image/jpeg;base64," + base64.b64encode(encoded.tobytes()).decode("ascii")
