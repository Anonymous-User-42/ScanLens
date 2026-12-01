export const SAMPLE_TEXT = 'COMPUTER VISION\nCPS843 OCR SCANNER\nThe quick brown fox\njumps over the lazy dog.\n1234567890';

export function reliableItems(items, minimum = .75) {
    return items.filter(item => Number.isFinite(item.score) && item.score >= minimum &&
        typeof item.text === 'string' && item.text.trim() && /[\p{L}\p{N}]/u.test(item.text) &&
        Array.isArray(item.poly) && item.poly.length >= 3 &&
        item.poly.every(p => Array.isArray(p) && p.length >= 2 && p.every(Number.isFinite)));
}

export function gpuRuntime(runtime) {
    return runtime?.detProvider === 'webgpu' && runtime?.recProvider === 'webgpu';
}

export function frameDifference(a, b) {
    if (!a || !b || a.length !== b.length) return Infinity;
    return a.reduce((sum, value, i) => sum + Math.abs(value - b[i]), 0) / a.length;
}

export function stableKey(items, codes) {
    return JSON.stringify([items.map(x => x.text.trim().toLowerCase()), codes.map(x => [x.format, x.text])]);
}
