// Course algorithms: all modes preserve image dimensions and coordinates.
export function enhance(data, w, h, mode) 
{
  if (mode === 'original') 
    return data;
  const n = w * h, gray = new Uint8ClampedArray(n), out = new Uint8ClampedArray(data.length);
  const hist = new Uint32Array(256); 
  let lo = 255, hi = 0;

  for (let i = 0; i < n; i++) 
    { 
      const v = Math.round(.299 * data[4 * i] + .587 * data[4 * i + 1] + .114 * data[4 * i + 2]); 
      gray[i] = v; 
      hist[v]++; 
      lo = Math.min(lo, v);
      hi = Math.max(hi, v); 
    }

  const lut = new Uint8ClampedArray(256); 
  let sum = 0;
  for (let j = 0; j < 256; j++) 
    { 
      sum += hist[j]; 
      lut[j] = n === hist[lo] ? j : 255 * (sum - hist[lo]) / (n - hist[lo]); 
    }

  const integral = mode === 'threshold' ? new Float64Array((w + 1) * (h + 1)) : null;
  if (integral) 
    for (let y = 1; y <= h; y++) 
    { 
      let row = 0; 
      for (let x = 1; x <= w; x++) 
        { 
          row += gray[(y - 1) * w + x - 1];
          integral[y * (w + 1) + x] = integral[(y - 1) * (w + 1) + x] + row;
        } 
    }

  const at = (x, y) => gray[Math.max(0, Math.min(h - 1, y)) * w + Math.max(0, Math.min(w - 1, x))];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) 
    {
      const i = y * w + x; 
      let v = gray[i];
      if (mode === 'equalize') v = lut[v];
      else if (mode === 'contrast') v = hi === lo ? v : 255 * (v - lo) / (hi - lo);
      else if (mode === 'median' || mode === 'sharpen') 
        {
          const a = []; 
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++)
          a.push(at(x + dx, y + dy));

          v = mode === 'median' ? a.sort((a, b) => a - b)[4] : 1.6 * v - .6 * (a[0] + 2 * a[1] + a[2] + 2 * a[3] + 4 * a[4] + 2 * a[5] + a[6] + 2 * a[7] + a[8]) / 16;
        } 
        else if (integral) 
          { 
            const x0 = Math.max(0, x - 15), y0 = Math.max(0, y - 15), x1 = Math.min(w, x + 16), y1 = Math.min(h, y + 16), s = w + 1;
            const mean = (integral[y1 * s + x1] - integral[y0 * s + x1] - integral[y1 * s + x0] + integral[y0 * s + x0]) / ((x1 - x0) * (y1 - y0)); 
            v = v > mean - 5 ? 255 : 0; 
          }

      out[4 * i] = out[4 * i + 1] = out[4 * i + 2] = v; 
      out[4 * i + 3] = data[4 * i + 3];
    } 
    return out;
}

export function cropRect(w, h, roi) 
{ 
  return roi ? [Math.round(w * .12), Math.round(h * .20), Math.max(1, Math.round(w * .76)), Math.max(1, Math.round(h * .60))] : [0, 0, w, h]; 
}

export function fitSize(w, h, max) 
{ 
  const s = Math.min(1, max / Math.max(w, h));
  return [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))]; 
}

export function cer(expected, actual) 
{ 
  const a = [...expected.replace(/\s+/g, ' ').trim()], b = [...actual.replace(/\s+/g, ' ').trim()];
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) 
    { 
      const row = [i]; 
      for (let j = 1; j <= b.length; j++)
        row[j] = Math.min(row[j - 1] + 1, prev[j] + 1, prev[j - 1] + (a[i - 1] !== b[j - 1])); 
      prev = row; 
    } 
  return a.length ? prev[b.length] / a.length : null; 
}

// Inverse homography from a unit rectangle to ordered image corners.
export function quadrilateralMap(points)
{
    if (points.length !== 4 || points.some(p => p.length !== 2 || !p.every(Number.isFinite)))
        throw Error('Four valid corners are required.');
    const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (points.some((a, i) => cross(a, points[(i + 1) % 4], points[(i + 2) % 4]) <= 1))
        throw Error('Select corners clockwise: top left, top right, bottom right, bottom left.');
    const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = points;
    const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
    const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
    const det = dx1 * dy2 - dx2 * dy1;
    if (Math.abs(det) < 1e-8) throw Error('Invalid document corners.');
    const g = (dx3 * dy2 - dx2 * dy3) / det, h = (dx1 * dy3 - dx3 * dy1) / det;
    const a = x1 - x0 + g * x1, b = x3 - x0 + h * x3;
    const d = y1 - y0 + g * y1, e = y3 - y0 + h * y3;
    return (u, v) =>
    {
        const z = g * u + h * v + 1;
        return [(a * u + b * v + x0) / z, (d * u + e * v + y0) / z];
    };
}

export function previewTransform(viewW, viewH, imageW, imageH, mirrored = false)
{
    const scale = Math.min(viewW / imageW, viewH / imageH);
    const x = (viewW - imageW * scale) / 2, y = (viewH - imageH * scale) / 2;
    return ([px, py]) => [x + (mirrored ? imageW - px : px) * scale, y + py * scale];
}

