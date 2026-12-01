"""Strict release smoke test. No mocks, skipped engines, or QR-only fallback.
Run with the project virtual environment before starting the web server.
"""
import importlib.metadata as metadata
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def verify():
    print('ScanLens 1.1.0 — real recognition checks', flush=True)
    for name in ('tensorflow', 'tf-keras', 'python-doctr', 'tf2onnx', 'onnx',
                 'protobuf', 'numpy', 'opencv-python', 'zxing-cpp'):
        print(f'{name}: {metadata.version(name)}', flush=True)

    # Use the exact same pipeline as POST /api/scan, including rendering.
    from main import process
    import zxingcpp  # Required; do not silently use OpenCV QR-only fallback.
    del zxingcpp

    for filename, expected in [('qr.png', 'CPS843-QR-TEST'), ('barcode.png', '5901234123457')]:
        result = process((ROOT / 'samples' / filename).read_bytes(), 'codes', 'original')
        require(result['decoder'] == 'ZXing-C++', 'ZXing-C++ did not run')
        require(expected in [c['text'] for c in result['codes']], f'{filename}: expected {expected!r}; got {result["codes"]!r}')
        require(result['preview'].startswith('data:image/jpeg;base64,'), 'Missing annotated preview')
        print(f'PASS {filename}: {expected}', flush=True)

    print('Loading pretrained TensorFlow OCR and running inference (first run downloads weights)...', flush=True)
    result = process((ROOT / 'samples' / 'text.png').read_bytes(), 'text', 'original')
    text = ' '.join(result['text'].upper().split())
    print('OCR output:', result['text'], flush=True)
    require('COMPUTER' in text and 'VISION' in text and 'SCANNER' in text,
            'OCR did not recognize expected words from the clean test image')
    require(bool(result['words']), 'No OCR bounding boxes returned')
    require(result['timing']['ocr_ms'] is not None, 'Missing OCR inference timing')
    require(result['preview'].startswith('data:image/jpeg;base64,'), 'Missing annotated preview')
    print('PASS real OCR', flush=True)

    # Test both branches in one request, on the same image.
    result = process((ROOT / 'samples' / 'qr.png').read_bytes(), 'both', 'original')
    require(result['decoder'] == 'ZXing-C++' and any(c['text'] == 'CPS843-QR-TEST' for c in result['codes']),
            'Combined mode failed to decode QR')
    require(result['timing']['ocr_ms'] is not None, 'Combined mode did not execute OCR')
    print('PASS combined mode', flush=True)
    print('PASS: real backend checks completed. Now test browser camera and phone manually.', flush=True)


if __name__ == '__main__':
    try:
        verify()
    except Exception:
        import traceback
        traceback.print_exc()
        print('FAIL: backend not ready. Do not treat this build as validated.', file=sys.stderr)
        sys.exit(1)
