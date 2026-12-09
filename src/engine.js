import { BrowserMultiFormatReader } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType, NotFoundException, ChecksumException, FormatException } from '@zxing/library';

const reader = new BrowserMultiFormatReader();
let engine = null, selected = null;

export async function gpuInfo()
{
    if (!navigator.gpu) return 'WebGPU not exposed by browser';
    try
    {
        const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
        if (!adapter) return 'No WebGPU adapter';
        const info = adapter.info;
        return `WebGPU adapter: ${[info?.vendor, info?.architecture, info?.description].filter(Boolean).join(' ') || 'available'}`;
    } catch (e) { return `WebGPU unavailable: ${e.message}`; }
}

async function createEngine(backend, worker, onStatus)
{
    onStatus('Loading OCR models…');
    const { PaddleOCR } = await import('@paddleocr/paddleocr-js');
    engine = await PaddleOCR.create({
        lang: 'en', ocrVersion: 'PP-OCRv5', worker, textRecognitionBatchSize: 4,
        ortOptions: { backend, numThreads: worker && globalThis.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1, simd: true }
    });
    selected = backend;
}

async function releaseEngine()
{
    const old = engine;
    engine = null;
    selected = null;
    if (old)
    {
        try { await old.dispose(); }
        catch (err) { console.warn('OCR cleanup:', err); }
    }
}

let wasmWorker = typeof Worker !== 'undefined' && typeof OffscreenCanvas !== 'undefined';

export async function recognize(canvas, backend, live, onStatus = () => {})
{
    if (engine && selected !== backend) await releaseEngine();
    const predict = async worker =>
    {
        if (!engine) await createEngine(backend, worker, onStatus);
        const start = performance.now();
        const [result] = await engine.predict(canvas, {
            textDetLimitSideLen: live ? Math.max(canvas.width, canvas.height) : 1280,
            textDetLimitType: 'max', textRecScoreThresh: .35
        });
        return { items: result.items, text: result.items.map(x => x.text).join('\n'), metrics: result.metrics, runtime: result.runtime, ms: performance.now() - start };
    };
    try
    {
        return await predict(backend === 'wasm' ? wasmWorker : true);
    }
    catch (err)
    {
        await releaseEngine();
        if (backend !== 'wasm' || !wasmWorker || live) throw err;
        wasmWorker = false;
        onStatus('CPU worker unavailable · trying compatible mode');
        return await predict(false);
    }
}

export function decode(canvas, thorough = false)
{
    reader.setHints(thorough ? new Map([[DecodeHintType.TRY_HARDER, true]]) : new Map());
    const start = performance.now();
    try
    {
        const r = reader.decodeFromCanvas(canvas);
        return { codes: [{ text: r.getText(), format: BarcodeFormat[r.getBarcodeFormat()], points: r.getResultPoints().map(p => [p.getX(), p.getY()]) }], ms: performance.now() - start };
    }
    catch (e)
    {
        if (e instanceof NotFoundException || e instanceof ChecksumException || e instanceof FormatException || ['NotFoundException', 'ChecksumException', 'FormatException'].includes(e.name)) return { codes: [], ms: performance.now() - start };
        throw e;
    }
}
