"""Run with python main.py. FastAPI serves both the PWA and the scan API."""
import argparse
import importlib.util
import logging
from pathlib import Path
from threading import Lock
from typing import Literal

import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool
from preprocessing import MODES
from scanner import Scanner, MAX_BYTES, decode_image, annotate, encode_preview

ROOT = Path(__file__).resolve().parent
app = FastAPI(title="ScanLens", version="1.1.0")
scanner = Scanner()
scan_lock = Lock()
app.mount("/static", StaticFiles(directory=ROOT / "static"), name="static")


@app.get("/")
def index():
    return FileResponse(ROOT / "static/index.html", headers={"Cache-Control": "no-cache"})


@app.get("/sw.js")
def service_worker():
    return FileResponse(ROOT / "static/sw.js", media_type="application/javascript", headers={"Cache-Control": "no-cache"})


@app.get("/api/health")
def health():
    return {"status": "ok", "version": "1.1.0", "ocr_loaded": scanner.ocr.model is not None,
            "ocr_verified": getattr(scanner.ocr, "verified", False),
            "tf2onnx_installed": importlib.util.find_spec("tf2onnx") is not None,
            "tf_keras_installed": importlib.util.find_spec("tf_keras") is not None,
            "tensorflow_installed": importlib.util.find_spec("tensorflow") is not None,
            "doctr_installed": importlib.util.find_spec("doctr") is not None,
            "zxing_installed": importlib.util.find_spec("zxingcpp") is not None}


def process(data, mode, method):
    image = decode_image(data)
    result, enhanced = scanner.scan(image, mode, method)
    result["preview"] = encode_preview(annotate(enhanced, result))
    return result


@app.post("/api/scan")
async def scan(request: Request, mode: Literal["text", "codes", "both"] = "both", method: str = "original"):
    if method not in MODES:
        raise HTTPException(400, "Unknown preprocessing method.")
    
    # One inference at a time. Never accumulate a queue of camera frames.
    if not scan_lock.acquire(blocking=False):
        raise HTTPException(429, "Scanner busy. Please retry.")
    try:
        data = bytearray()
        async for chunk in request.stream():
            if len(data) + len(chunk) > MAX_BYTES:
                raise HTTPException(413, "Image exceeds 10 MB.")
            data.extend(chunk)
        try:
            result = await run_in_threadpool(process, bytes(data), mode, method)
        except ValueError as exc:
            raise HTTPException(400, str(exc)) from exc
        except ModuleNotFoundError as exc:
            logging.exception("Scan dependency missing")
            raise HTTPException(503, f"Missing Python module: {exc.name}. Install requirements.txt and run python verify_install.py.") from exc
        except Exception as exc:
            logging.exception("Scan failed")
            raise HTTPException(503, "Scan failed. Check the server terminal for details.") from exc
        return JSONResponse(result, headers={"Cache-Control": "no-store"})
    finally:
        scan_lock.release()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--cert")
    parser.add_argument("--key")
    args = parser.parse_args()
    if bool(args.cert) != bool(args.key):
        parser.error("Specify both --cert and --key for HTTPS.")
    uvicorn.run(app, host=args.host, port=args.port, ssl_certfile=args.cert, ssl_keyfile=args.key)
