import { enhance, fitSize, cer } from './filters.js';
import { recognize, decode } from './engine.js';
import { SAMPLE_TEXT, gpuRuntime } from './quality.js';

export function canvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
}

export async function loadImage(blob) {
    const url = URL.createObjectURL(blob);
    try {
        const image = new Image();
        await new Promise((resolve, reject) => {
            image.onload = resolve;
            image.onerror = () => reject(Error('Unsupported image format. Try JPEG or PNG.'));
            image.src = url;
        });
        const [w, h] = fitSize(image.naturalWidth, image.naturalHeight, 2400);
        const c = canvas(w, h);
        c.getContext('2d').drawImage(image, 0, 0, w, h);
        return c;
    } finally { URL.revokeObjectURL(url); }
}

export async function sample(name) {
    const response = await fetch(`/samples/${name}`);
    if (!response.ok) throw Error(`Sample unavailable: ${response.status}`);
    return loadImage(await response.blob());
}

export function signature(source) {
    const c = canvas(24, 18), ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(source, 0, 0, c.width, c.height);
    const pixels = ctx.getImageData(0, 0, c.width, c.height).data;
    return Array.from({ length: c.width * c.height }, (_, i) => .299 * pixels[4*i] + .587 * pixels[4*i+1] + .114 * pixels[4*i+2]);
}

export function drawOutlines(ctx, items, codes) {
    function outline(points, color) {
        if (!points?.length) return;
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(2, ctx.canvas.width / 320);
        ctx.lineJoin = 'round';
        ctx.beginPath();
        points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
        if (points.length > 2) ctx.closePath();
        ctx.stroke();
        if (points.length === 1) ctx.strokeRect(points[0][0]-5, points[0][1]-5, 10, 10);
    }
    items.forEach(r => outline(r.poly, '#71ffb8'));
    codes.forEach(r => outline(r.points, '#50c5ff'));
}

export async function scan(source, settings, live = false, status = () => {}) {
    const start = performance.now();
    const [w, h] = fitSize(source.width, source.height, live ? settings.quality : 1600);
    const c = canvas(w, h), ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(source, 0, 0, w, h);
    const t = performance.now();
    if (settings.filter !== 'original') {
        const image = ctx.getImageData(0, 0, w, h);
        image.data.set(enhance(image.data, w, h, settings.filter));
        ctx.putImageData(image, 0, 0);
    }
    const preprocessMs = performance.now() - t;
    const code = settings.mode === 'text' ? { codes: [], ms: 0 } : decode(c);
    const ocr = settings.mode === 'codes' ? { text: '', items: [], ms: 0, runtime: null } :
        await recognize(c, settings.backend, live, status);
    return { canvas: c, items: ocr.items, text: ocr.text, codes: code.codes, runtime: ocr.runtime,
        metrics: ocr.metrics, preprocessMs, ocrMs: ocr.ms, codeMs: code.ms, totalMs: performance.now() - start };
}

export async function verifyBackend(requested, status) {
    if (requested === 'wasm') return { backend: 'wasm', live: false, reason: 'CPU capture only' };
    let failure = 'WebGPU unavailable';
    if (navigator.gpu) {
        try {
            status('Checking GPU recognition…');
            const image = await sample('text.png');
            const result = await scan(image, { mode: 'text', backend: 'webgpu', filter: 'original', quality: 640 }, false, status);
            const error = cer(SAMPLE_TEXT, result.text);
            if (gpuRuntime(result.runtime) && result.items.length && error <= .05)
                return { backend: 'webgpu', live: true, reason: 'GPU verified', probeCer: error };
            failure = `GPU recognition check failed (CER ${(error * 100).toFixed(1)}%)`;
        } catch (e) { failure = `GPU check failed: ${e.message || e}`; }
    }
    if (requested === 'webgpu') throw Error(`${failure}. Select Automatic or CPU in Settings.`);
    return { backend: 'wasm', live: false, reason: `${failure}; CPU capture only` };
}
