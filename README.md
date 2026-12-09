# ScanLens

ScanLens is a camera-first progressive web app for text, QR code and barcode recognition. It runs pretrained PP-OCRv5 models and ZXing in the browser, with WebGPU acceleration when verified and a WebAssembly CPU fallback. Images are processed on the device; the Python server only serves static assets.

## Features

- Live recognition on a verified GPU; capture and import on CPU.
- Responsive camera preview, detection overlays and capture details.
- Grayscale, histogram equalization, contrast stretching, median filtering, unsharp masking and adaptive thresholding, plus an original-image baseline.
- Still-image rotation and four-corner planar perspective correction.
- Device-specific performance and accuracy benchmarks.

## Getting started

Requirements: Node.js 22 (recommended), npm, Python 3.10+, and a modern browser. An internet connection is needed for dependency installation and initial model downloads. On Bazzite, install Node with `brew install node` if needed.

```sh
npm ci
npm test
python -m unittest discover -s tests -p 'test*.py'
npm run build
python main.py --port 8002
```

Open <http://localhost:8002/?debug=1>. The debug URL skips service worker registration. Use a fresh port or clear old site data if an earlier service worker controls the origin. Build again after source changes. `dist/` and `node_modules/` are generated, ignored files.

### Android (USB)

Install Android platform-tools, enable USB debugging, and authorize the development computer on the phone. Connect a data cable and run:

```sh
adb devices -l
python usb.py --port 8002
```

The launcher starts the built app, sets up a reverse port mapping per authorized device and opens Chrome. It watches for reconnects. If Chrome does not open automatically, navigate to `http://localhost:8002/?debug=1` on the phone. No certificate is required for localhost. Stop the launcher with Ctrl+C. Use `--once` if a server is already running.

### iPhone and iPad (HTTPS)

ADB is Android-only. Use a trusted HTTPS deployment or serve the app over a private Wi-Fi network with a locally trusted development certificate. iOS 26 Safari exposes WebGPU, but browser support alone does not establish ONNX/PaddleOCR compatibility; Automatic verifies actual recognition before enabling live scanning. WASM capture is the fallback. iPhone 13 and newer running current iOS are the recommended initial test targets. Older iOS versions may lack required WASM, worker or GPU features.

For local HTTPS development on Bazzite:

```sh
brew install mkcert
mkcert -install
ip -4 addr
# Substitute the laptop's actual private LAN IPv4 address.
mkcert -cert-file scanlens.pem -key-file scanlens-key.pem 192.168.1.42 localhost 127.0.0.1
python main.py --host 0.0.0.0 --port 8443 --cert scanlens.pem --key scanlens-key.pem
```

On your own test iPhone, install only the public `rootCA.pem` from `mkcert -CAROOT`, then enable full trust under Settings > General > About > Certificate Trust Settings. Never transfer or commit any private key. Open `https://192.168.1.42:8443/?debug=1` in Safari (use the actual IP). Both devices must share a network; allow TCP 8443 only on your private network if necessary. Remove the development CA after testing. For normal PWA installation, open the HTTPS URL without `?debug=1` and choose Add to Home Screen. First-time external model downloads may require internet even when the UI is cached.

## Usage

Open the camera or import an image. Rear-camera preview is unmirrored; front-camera preview is mirrored when the browser identifies the facing mode (or the camera selection/label indicates a front camera). Recognition always uses the unmirrored input. The shutter freezes a frame; Details contains recognized text, codes and copy controls. Rotate 90° or Straighten document applies only to the current still image. For perspective correction, select top-left, top-right, bottom-right and bottom-left corners in that order; X cancels selection. Reimport/retake to restore the original after a geometry change.

Choose Enhancement in Settings. The captured preview shows the exact filtered recognition image; changing the setting on a capture automatically rescans it. The live video remains natural, with the latest processed frame available under Settings > Recognition input. Select Original to compare without enhancement. On GPU, live resolution defaults to Balanced (960 px); choose Fast (640 px) or Detailed (1280 px) in Developer tools to trade detail for speed.

## Source layout

| Path | Responsibility |
| --- | --- |
| `src/app.js` | Camera, settings, capture and UI state |
| `src/scanner.js` | Shared preprocessing, geometry, recognition and rendering |
| `src/engine.js` | PaddleOCR/ONNX and ZXing integration |
| `src/filters.js` | Pixel enhancement, resizing, homography and CER |
| `src/quality.js` | Confidence and temporal stability |
| `src/benchmark.js` | Accuracy and timing experiments |
| `public/` | PWA shell, icons, samples and manifest |
| `main.py`, `usb.py` | Static server and Android test launcher |
| `baseline/` | Archived Python/TensorFlow comparison implementation |

## Evaluation

Open Settings > Developer tools > Run benchmark. Select the desired backend and enhancement beforehand, then export JSON. Benchmark output includes raw recognition, CER, exact barcode payload checks, runtime metadata and timing. Use Original for baseline comparisons. The GPU safety probe always uses the original sample regardless of selected enhancement. Live confidence filtering is not applied to benchmark results. See [TESTING.md](TESTING.md) for the release checklist and [CHANGELOG.md](CHANGELOG.md) for changes.

## Dependencies and references

- [PaddleOCR.js](https://github.com/PaddlePaddle/PaddleOCR/tree/main/paddleocr-js): pretrained detection and recognition.
- [ONNX Runtime Web](https://onnxruntime.ai/docs/get-started/with-javascript/web.html): inference execution.
- [ZXing browser](https://github.com/zxing-js/browser): QR and barcode decoding.
- [Vite](https://vite.dev/): development and production bundling.
- [WebKit Safari 26](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/): WebGPU availability.
- [Apple certificate trust](https://support.apple.com/en-ca/102390): HTTPS testing.

CPS843 — Introduction to Computer Vision, Toronto Metropolitan University. Pretrained models are used without training. Recognition confidence is an estimate and results must be reviewed.
