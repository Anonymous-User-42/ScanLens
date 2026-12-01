import { BrowserMultiFormatReader } from '@zxing/browser';
import { BarcodeFormat, NotFoundException, ChecksumException, FormatException } from '@zxing/library';

const reader = new BrowserMultiFormatReader();
let engine = null, selected = null;

export async function gpuInfo() {
    if (!navigator.gpu) return 'WebGPU not exposed by browser';
    try {
        const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
        if (!adapter) return 'No WebGPU adapter';
        const info = adapter.info;
        return `WebGPU adapter: ${[info?.vendor, info?.architecture, info?.description].filter(Boolean).join(' ') || 'available'}`;
    } catch (e) { return `WebGPU unavailable: ${e.message}`; }
}

export async function recognize(canvas, backend, live, onStatus = () => {}) {
    if (engine && selected !== backend) {
        await engine.dispose();
        engine = null;
    }
    if (!engine) {
        onStatus('Loading OCR models…');
        const { PaddleOCR } = await import('@paddleocr/paddleocr-js');
        engine = await PaddleOCR.create({
            lang: 'en', ocrVersion: 'PP-OCRv5', worker: true, textRecognitionBatchSize: 4,
            ortOptions: { backend, numThreads: globalThis.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1, simd: true }
        });
        selected = backend;
    }
    const start = performance.now();
    const [result] = await engine.predict(canvas, {
        textDetLimitSideLen: live ? Math.max(canvas.width, canvas.height) : 1280,
        textDetLimitType: 'max', textRecScoreThresh: .35
    });
    return { items: result.items, text: result.items.map(x => x.text).join('\n'), metrics: result.metrics, runtime: result.runtime, ms: performance.now() - start };
}

export function decode(canvas) {
    const start = performance.now();
    try {
        const r = reader.decodeFromCanvas(canvas);
        return { codes: [{ text: r.getText(), format: BarcodeFormat[r.getBarcodeFormat()], points: r.getResultPoints().map(p => [p.getX(), p.getY()]) }], ms: performance.now() - start };
    } catch (e) {
        if (e instanceof NotFoundException || e instanceof ChecksumException || e instanceof FormatException || ['NotFoundException', 'ChecksumException', 'FormatException'].includes(e.name)) return { codes: [], ms: performance.now() - start };
        throw e;
    }
}
