import { enhance, fitSize, cer, quadrilateralMap } from './filters.js';
import { recognize, decode } from './engine.js';
import { SAMPLE_TEXT, gpuRuntime } from './quality.js';

export function canvas(w, h)
{
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
}

export async function loadImage(blob)
{
    const url = URL.createObjectURL(blob);
    try
    {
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

export async function sample(name)
{
    const response = await fetch(`/samples/${name}`);
    if (!response.ok) throw Error(`Sample unavailable: ${response.status}`);
    return loadImage(await response.blob());
}

export function signature(source)
{
    const c = canvas(24, 18), ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(source, 0, 0, c.width, c.height);
    const pixels = ctx.getImageData(0, 0, c.width, c.height).data;
    return Array.from({ length: c.width * c.height }, (_, i) => .299 * pixels[4*i] + .587 * pixels[4*i+1] + .114 * pixels[4*i+2]);
}

export { previewTransform } from './filters.js';

export function drawOutlines(ctx, items, codes, project = p => p, labels = false)
{
    const occupied = [];
    function outline(points, color, text)
    {
        if (!points?.length) return;
        points = points.map(project);
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(2, ctx.canvas.width / 320);
        ctx.lineJoin = 'round';
        ctx.beginPath();
        points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
        if (points.length > 2) ctx.closePath();
        ctx.stroke();
        if (points.length === 1) ctx.strokeRect(points[0][0] - 5, points[0][1] - 5, 10, 10);
        if (!labels || !text) return;
        const size = Math.max(12, Math.min(18, ctx.canvas.width / 48));
        ctx.font = `${size}px system-ui, sans-serif`;
        const label = text.length > 48 ? `${text.slice(0, 45)}…` : text;
        const width = Math.min(ctx.canvas.width, ctx.measureText(label).width + 8);
        const x = Math.max(0, Math.min(ctx.canvas.width - width, Math.min(...points.map(p => p[0]))));
        const y = Math.max(0, Math.min(...points.map(p => p[1])) - size - 5);
        const box = [x, y, x + width, y + size + 5];
        if (occupied.some(b => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) return;
        occupied.push(box);
        ctx.fillStyle = '#14272bee';
        ctx.fillRect(x, y, width, size + 5);
        ctx.fillStyle = color;
        ctx.fillText(label, x + 4, y + size, Math.max(1, width - 8));
    }
    items.forEach(r => outline(r.poly, '#71ffb8', r.text));
    codes.forEach(r => outline(r.points, '#50c5ff', r.text));
}

export function rotateImage(source)
{
    const c = canvas(source.height, source.width), ctx = c.getContext('2d');
    ctx.translate(c.width, 0);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(source, 0, 0);
    return c;
}

export function straightenImage(source, corners)
{
    const [a, b, c, d] = corners;
    const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
    const [w, h] = fitSize(Math.max(dist(a, b), dist(d, c)), Math.max(dist(a, d), dist(b, c)), 1600);
    if (w < 16 || h < 16) throw Error('Select a larger document area.');
    const map = quadrilateralMap(corners);
    const original = source.getContext('2d').getImageData(0, 0, source.width, source.height);
    const output = canvas(w, h), ctx = output.getContext('2d');
    const pixels = ctx.createImageData(w, h);
    const at = (x, y, k) => original.data[(y * source.width + x) * 4 + k];
    for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++)
        {
            const [sx, sy] = map(x / (w - 1), y / (h - 1));
            const px = Math.max(0, Math.min(source.width - 1, sx));
            const py = Math.max(0, Math.min(source.height - 1, sy));
            const x0 = Math.floor(px), y0 = Math.floor(py);
            const x1 = Math.min(source.width - 1, x0 + 1), y1 = Math.min(source.height - 1, y0 + 1);
            const u = px - x0, v = py - y0;
            const i = (y * w + x) * 4;
            for (let k = 0; k < 4; k++)
            {
                pixels.data[i + k] = (1 - v) * ((1 - u) * at(x0, y0, k) + u * at(x1, y0, k)) + v * ((1 - u) * at(x0, y1, k) + u * at(x1, y1, k));
            }
        }
    ctx.putImageData(pixels, 0, 0);
    return output;
}

export async function scan(source, settings, live = false, status = () => {})
{
    const start = performance.now();
    const [w, h] = fitSize(source.width, source.height, live ? settings.quality : 1600);
    const c = canvas(w, h), ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(source, 0, 0, w, h);
    const t = performance.now();
    if (settings.filter !== 'original')
    {
        const image = ctx.getImageData(0, 0, w, h);
        image.data.set(enhance(image.data, w, h, settings.filter));
        ctx.putImageData(image, 0, 0);
    }
    const preprocessMs = performance.now() - t;
    const code = settings.mode === 'text' ? { codes: [], ms: 0 } : decode(c);
    if (!live && settings.mode !== 'text' && !code.codes.length)
    {
        const rotated = rotateImage(c);
        const retry = decode(rotated, true);
        code.ms += retry.ms;
        code.codes = retry.codes.map(r => ({ ...r, points: r.points.map(([x, y]) => [y, h - 1 - x]) }));
    }
    const ocr = settings.mode === 'codes' ? { text: '', items: [], ms: 0, runtime: null } :
        await recognize(c, settings.backend, live, status);
    return { canvas: c, filter: settings.filter, items: ocr.items, text: ocr.text, codes: code.codes, runtime: ocr.runtime,
        metrics: ocr.metrics, preprocessMs, ocrMs: ocr.ms, codeMs: code.ms, totalMs: performance.now() - start };
}

export async function verifyBackend(requested, status)
{
    if (requested === 'wasm') return { backend: 'wasm', live: false, reason: 'CPU capture only' };
    let failure = 'WebGPU unavailable';
    if (navigator.gpu)
    {
        try
        {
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
