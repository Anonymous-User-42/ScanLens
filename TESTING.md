# Validation checklist

## Automated checks

```sh
npm ci
npm test
python -m unittest discover -s tests -p 'test*.py'
npm run build
```

Maintenance environment: 20 JavaScript tests passed and 2 Python USB tests passed. JavaScript source syntax checks passed. The production build was attempted but could not run: the archive did not include `node_modules`, npm registry DNS resolution failed (EAI_AGAIN), and Vite was unavailable. Do not use an old `dist/` folder as evidence of the revised build. No actual OCR, browser, GPU, mobile or latency measurements were made on this revision.

## Manual release checks

| Check | Procedure | Expected |
| --- | --- | --- |
| Basic recognition | Import `public/samples/text.png`, `qr.png`, `barcode.png` in relevant mode | OCR returns text; QR payload `CPS843-QR-TEST`; EAN-13 `5901234123457` |
| Enhancement | Import low-light image with Original, select Contrast or Threshold, close Settings | Automatic rescan; capture appearance and active filter change; original input preserved for future rescans |
| Camera enhancement | Capture a document, switch filters and rescan | Displayed image is the actual recognition input, not original preview |
| Live enhancement | Select filter and verified GPU, hold a target steady, reopen Settings > Recognition input | Latest filtered canvas matches indicated mode; video remains live in camera view |
| Front camera | Hold printed text, move hand left/right, capture | Preview behaves like mirror; labels readable; captured text is not reversed |
| Rear camera | Repeat with rear camera in portrait and landscape | No mirroring; boxes align with contained preview; no stale outlines after orientation change |
| Stability | Hold text steady, move target gradually, then move away | Stable regions persist through a single miss; stale boxes disappear on sustained motion |
| Capture controls | Capture, open details, copy, rescan, discard | Existing actions work without duplicate inference |
| Rotation | Import 90°/180° text or barcode, use Rotate as necessary | Rescan uses the rotated image; boxes match the new image |
| Perspective | Capture a tilted flat page, select four corners with Straighten | Rectified image appears and is rescanned; invalid or crossed corners rejected; X cancels corner selection |
| GPU/CPU | Run Automatic, Require WebGPU and CPU benchmarks | Runtime providers recorded; only verified GPU enables live OCR; strict GPU errors are visible |
| Legacy fallback | Try CPU on a browser that cannot run worker mode | One main-thread WASM retry; unsupported engines report error instead of claiming success |
| Device coverage | Honor, Redmi, modern iPhone Safari, laptop | Record OS, browser, runtime provider, correctness and warm latency for each; don't infer success from GPU availability |
| PWA | Load without debug query, install via browser, reopen | App shell loads; camera permission and runtime verified separately |

Run benchmarks on the same device and same samples with Original and each enhancement. Export JSON for each selection. Compare raw CER and exact payload success, distinguish initialization from inference, and record observed live responsiveness separately. The V2 Xiaomi JSON remains historical evidence only.
