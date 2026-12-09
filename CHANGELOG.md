# Changelog

## 3.1.0 — V3 Maintenance Update

### Improvements

- Display the processed recognition canvas on still captures, identify the active enhancement, and automatically rescan after enhancement changes.
- Display the latest live recognition input in Settings without replacing the live camera preview.
- Update benchmarks to respect and record the selected image enhancement.
- Correct front-camera mirroring while preserving raw recognition input and accurate overlay coordinates.
- Improve live detection stability through spatial association, confidence filtering, and temporary retention of missed detections.
- Increase the default live scanning resolution to 960 px while retaining 640 px and 1280 px alternatives.
- Add still-image rotation and planar perspective correction using homography and bilinear interpolation.
- Improve rotated barcode recognition through a secondary decoding attempt on still images.

### Compatibility and Fixes

- Retain GPU recognition validation and CPU capture-only fallback.
- Add single-threaded WASM fallback when worker-based CPU inference fails or is unavailable.
- Correct standalone PWA viewport sizing to prevent camera controls and capture details from being clipped.
- Update Vite from 6.3.5 to 6.4.6 to address reported security vulnerabilities.
- Update the application version and service-worker cache.

### Validation

- All 20 automated regression tests passed.
- Production build completed successfully.
- Application functionality tested on desktop and Android devices.

### Maintenance

- Preserve the existing architecture, application icons, Python server, USB launcher, baseline implementation, and datasets.
- Update project documentation and testing instructions.