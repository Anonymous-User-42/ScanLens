import { scan, sample } from './scanner.js';
import { cer } from './filters.js';
import { SAMPLE_TEXT } from './quality.js';

export async function runBenchmark(settings, onUpdate)
{
    const cases = [
        ['qr.png', 'codes', 'CPS843-QR-TEST'], ['barcode.png', 'codes', '5901234123457'],
        ['text.png', 'text', SAMPLE_TEXT], ['text_low_light.png', 'text', SAMPLE_TEXT], ['text_blur.png', 'text', SAMPLE_TEXT]
    ];
    const rows = [];
    for (const [name, mode, expected] of cases)
    {
        try
        {
            const r = await scan(await sample(name), { ...settings, mode });
            const error = mode === 'text' ? cer(expected, r.text) : null;
            rows.push({ name, expected, backend: settings.backend, filter: settings.filter, text: r.text,
                codes: r.codes.map(({ text, format }) => ({ text, format })), runtime: r.runtime, metrics: r.metrics,
                preprocessMs: r.preprocessMs, ocrMs: r.ocrMs, codeMs: r.codeMs, totalMs: r.totalMs,
                cer: error, pass: mode === 'codes' ? r.codes.some(c => c.text === expected) : error <= .05 });
        } catch (e) { rows.push({ name, backend: settings.backend, filter: settings.filter, pass: false, error: String(e) }); }
        onUpdate(rows);
    }
    return rows;
}
