export const SAMPLE_TEXT = 'COMPUTER VISION\nCPS843 OCR SCANNER\nThe quick brown fox\njumps over the lazy dog.\n1234567890';

export function reliableItems(items, minimum = .75)
{
    return items.filter(item => Number.isFinite(item.score) && item.score >= minimum &&
        typeof item.text === 'string' && item.text.trim() && /[\p{L}\p{N}]/u.test(item.text) &&
        Array.isArray(item.poly) && item.poly.length >= 3 &&
        item.poly.every(p => Array.isArray(p) && p.length >= 2 && p.every(Number.isFinite)));
}

export function gpuRuntime(runtime)
{
    return runtime?.detProvider === 'webgpu' && runtime?.recProvider === 'webgpu';
}

export function frameDifference(a, b)
{
    if (!a || !b || a.length !== b.length) return Infinity;
    return a.reduce((sum, value, i) => sum + Math.abs(value - b[i]), 0) / a.length;
}

export function stableKey(items, codes)
{
    return JSON.stringify([items.map(x => x.text.trim().toLowerCase()), codes.map(x => [x.format, x.text])]);
}

function bounds(points)
{
    const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

function nearby(a, b)
{
    const x = bounds(a), y = bounds(b);
    const dx = Math.abs((x[0] + x[2] - y[0] - y[2]) / 2);
    const dy = Math.abs((x[1] + x[3] - y[1] - y[3]) / 2);
    return dx <= Math.max(10, (x[2] - x[0]) * .4) && dy <= Math.max(10, (x[3] - x[1]) * .5);
}

export function stabilize(previous, items, codes)
{
    const next = [], used = new Set();
    const candidates = [
        ...items.map(value => ({ type: 'text', value, points: value.poly })),
        ...codes.filter(value => value.points?.length).map(value => ({ type: 'code', value, points: value.points }))
    ];
    for (const candidate of candidates)
    {
        const match = previous.find(p => !used.has(p) && p.type === candidate.type &&
            p.value.text.trim().toLowerCase() === candidate.value.text.trim().toLowerCase() &&
            p.value.format === candidate.value.format && nearby(p.points, candidate.points));
        if (match) used.add(match);
        next.push({ ...candidate, misses: 0, visible: candidate.type === 'code' || candidate.value.score >= .9 || !!match });
    }
    for (const p of previous)
        if (!used.has(p) && p.visible && p.misses < 1 &&
            !next.some(c => c.visible && c.type === p.type && nearby(c.points, p.points)))
            next.push({ ...p, misses: p.misses + 1 });
    return next;
}
