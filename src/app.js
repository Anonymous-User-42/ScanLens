import { canvas, loadImage, scan, signature, drawOutlines, verifyBackend } from './scanner.js';
import { gpuInfo } from './engine.js';
import { reliableItems, frameDifference, stableKey, gpuRuntime } from './quality.js';
import { runBenchmark } from './benchmark.js';

const $ = id => document.getElementById(id);
const video = $('video'), overlay = $('overlay'), result = $('result');
let stream = null, facing = 'environment', starting = false, torch = false;
let last = null, work = null, timer = null, epoch = 0, backend = null;
let previousKey = '', misses = 0, shownSignature = null, benchmark = null, panel = null;
const status = message => { $('status').textContent = message; };
const settings = () => ({ mode: $('mode').value, backend: $('backend').value, filter: $('filter').value, quality: Number($('quality').value) });

function clearOverlay() {
    overlay.hidden = true;
    shownSignature = null;
}

function pauseLive() {
    epoch++;
    clearTimeout(timer);
    clearOverlay();
    previousKey = '';
    misses = 0;
}

function render() {
    const captured = !!last;
    video.hidden = captured || !stream;
    result.hidden = !captured;
    $('welcome').hidden = captured || !!stream;
    $('camera-tools').hidden = captured || !stream;
    $('capture-tools').hidden = !captured;
    $('shutter').hidden = captured || !stream;
    $('import-idle').hidden = captured || !!stream;
    $('details-toggle').hidden = !captured;
    $('torch').hidden = !stream?.getVideoTracks()[0]?.getCapabilities?.().torch;
    if (!captured) showDetails(false);
}

function showDetails(open) {
    $('details').hidden = !open;
    $('details-toggle').setAttribute('aria-expanded', String(open));
    $('chevron').textContent = open ? '⌄' : '⌃';
}

function pulse(id) {
    const el = $(id);
    el.classList.remove('pulse');
    void el.offsetWidth;
    el.classList.add('pulse');
}

function frame() {
    if (!stream || !video.videoWidth) throw Error('Camera is not ready');
    const c = canvas(video.videoWidth, video.videoHeight);
    c.getContext('2d').drawImage(video, 0, 0);
    return c;
}

async function startCamera() {
    if (starting || stream) return;
    starting = true;
    try {
        if (!navigator.mediaDevices?.getUserMedia) throw Error('Camera requires localhost or trusted HTTPS.');
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } }, audio: false });
        video.srcObject = stream;
        render();
        await video.play();
        const track = stream.getVideoTracks()[0];
        if (track.getCapabilities?.().focusMode?.includes('continuous'))
            await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
        render();
        status('Camera ready');
        resumeLive();
    } catch (e) { stopCamera(); status(e.message || String(e)); }
    finally { starting = false; }
}

function stopCamera() {
    pauseLive();
    stream?.getTracks().forEach(track => track.stop());
    stream = null;
    video.srcObject = null;
    torch = false;
    render();
}

async function withWork(fn) {
    while (work) await work.catch(() => {});
    const job = Promise.resolve().then(fn);
    work = job;
    try { return await job; }
    finally { if (work === job) work = null; }
}

async function resolveBackend(s, notify) {
    if (backend?.requested === s.backend) return backend;
    const choice = await verifyBackend(s.backend, notify);
    backend = { ...choice, requested: s.backend };
    $('runtime').textContent = choice.reason;
    return backend;
}

function resumeLive() {
    pauseLive();
    if (!stream || last || panel || document.hidden) return;
    if (settings().backend === 'wasm') { status('CPU mode · capture to scan'); return; }
    const token = epoch;
    withWork(async () => {
        if (token !== epoch) return;
        const choice = await resolveBackend(settings(), message => { if (token === epoch) status(message); });
        if (token !== epoch) return;
        if (!choice.live) { status('CPU mode · capture to scan'); return; }
        status('Live scanning');
        timer = setTimeout(() => liveLoop(token), 0);
    }).catch(e => { if (token === epoch) status(e.message || String(e)); });
}

async function liveLoop(token) {
    if (token !== epoch || !stream || last || panel) return;
    if (work) { timer = setTimeout(() => liveLoop(token), 100); return; }
    try {
        await withWork(async () => {
            if (token !== epoch) return;
            const s = { ...settings(), backend: 'webgpu' };
            const image = frame(), fingerprint = signature(image);
            const r = await scan(image, s, true);
            if (token !== epoch) return;
            if (s.mode !== 'codes' && !gpuRuntime(r.runtime)) throw Error('GPU provider changed during inference');
            const items = reliableItems(r.items), codes = r.codes;
            if (frameDifference(fingerprint, signature(video)) > 12) {
                clearOverlay(); previousKey = ''; status('Hold steady'); return;
            }
            const key = stableKey(items, codes);
            if (!items.length && !codes.length) {
                previousKey = '';
                if (++misses >= 2) { clearOverlay(); status('Looking for readable text or codes'); }
                return;
            }
            misses = 0;
            if (key !== previousKey) { previousKey = key; return; }
            overlay.width = r.canvas.width;
            overlay.height = r.canvas.height;
            drawOutlines(overlay.getContext('2d'), items, codes);
            overlay.hidden = false;
            shownSignature = fingerprint;
            status(`${items.length} text regions · ${codes.length} codes`);
        });
    } catch (e) {
        if (token !== epoch) return;
        pauseLive();
        backend = settings().backend === 'auto' ? { requested: 'auto', backend: 'wasm', live: false, reason: `GPU error: ${e.message}` } : null;
        $('runtime').textContent = e.message || String(e);
        status(backend ? 'GPU failed · capture using CPU' : 'GPU failed · select CPU in Settings');
        return;
    }
    if (token === epoch) timer = setTimeout(() => liveLoop(token), 120);
}

setInterval(() => {
    if (shownSignature && stream && !last && video.videoWidth && frameDifference(shownSignature, signature(video)) > 12) {
        clearOverlay(); previousKey = ''; status('Hold steady');
    }
}, 180);

function displayCapture(image, r = null) {
    result.width = r ? r.canvas.width : image.width;
    result.height = r ? r.canvas.height : image.height;
    const ctx = result.getContext('2d');
    ctx.drawImage(image, 0, 0, result.width, result.height);
    if (r) drawOutlines(ctx, reliableItems(r.items), r.codes);
    const items = r ? reliableItems(r.items) : [], codes = r?.codes || [];
    $('text').value = items.map(item => item.text).join('\n');
    $('copy').disabled = !items.length;
    $('codes').replaceChildren(...codes.map(code => {
        const li = document.createElement('li');
        li.textContent = `${code.format}: ${code.text}`;
        return li;
    }));
    if (!codes.length) $('codes').textContent = 'No codes detected';
    $('summary').textContent = r ? `${items.length} text regions · ${codes.length} codes — Details` : 'Scanning image…';
    $('result-note').textContent = r ? (items.length || codes.length ? 'Review extracted content before using it.' : 'No reliable result. Try better lighting, focus or a different filter.') : 'Recognition in progress.';
    $('timing').textContent = r ? `${r.totalMs.toFixed(0)} ms · ${r.runtime?.detProvider || 'Code decoder'}` : '';
}

async function capture(image) {
    pauseLive();
    last = image;
    const token = epoch;
    showDetails(false);
    render();
    displayCapture(image);
    pulse('close-capture');
    status('Scanning captured image…');
    $('rescan').disabled = true;
    try {
        await withWork(async () => {
            if (token !== epoch) return;
            const s = settings();
            const notify = message => { if (token === epoch) status(message); };
            const choice = s.mode === 'codes' ? { backend: s.backend } : await resolveBackend(s, notify);
            if (token !== epoch) return;
            let r;
            try {
                r = await scan(image, { ...s, backend: choice.backend }, false, notify);
                if (s.mode !== 'codes' && choice.backend === 'webgpu' && !gpuRuntime(r.runtime)) throw Error('GPU provider changed during inference');
            }
            catch (e) {
                if (s.backend !== 'auto' || choice.backend !== 'webgpu') throw e;
                backend = { requested: 'auto', backend: 'wasm', live: false, reason: `GPU error: ${e.message}` };
                $('runtime').textContent = backend.reason;
                r = await scan(image, { ...s, backend: 'wasm' }, false, notify);
            }
            if (token !== epoch) return;
            displayCapture(image, r);
            status('Capture ready');
            pulse('details-toggle');
        });
    } catch (e) {
        if (token === epoch) {
            status(e.message || String(e));
            $('summary').textContent = 'Scan failed — Details';
            $('result-note').textContent = e.message || String(e);
            if (settings().mode === 'both') {
                try {
                    const codes = await withWork(() => scan(image, { ...settings(), mode: 'codes' }));
                    if (token === epoch) {
                        displayCapture(image, codes);
                        $('result-note').textContent = `Text recognition failed: ${e.message || e}. Code results remain available.`;
                        status('Text unavailable · code scan complete');
                    }
                } catch (err) { console.error(err); }
            }
        }
    } finally { if (token === epoch) $('rescan').disabled = false; }
}

function discard() {
    pauseLive();
    last = null;
    $('rescan').disabled = false;
    render();
    if (stream) resumeLive(); else status('Ready');
}

function openPanel(id) {
    if (!last) pauseLive();
    panel = id;
    $(id).hidden = false;
    $('backdrop').hidden = false;
}

function closePanel() {
    if (!panel) return;
    $(panel).hidden = true;
    $('backdrop').hidden = true;
    panel = null;
    if (!last) resumeLive();
}

$('camera').onclick = startCamera;
$('stop').onclick = () => { stopCamera(); status('Camera stopped'); };
$('switch').onclick = async () => {
    if (starting) return;
    stopCamera();
    facing = facing === 'environment' ? 'user' : 'environment';
    await startCamera();
};
$('torch').onclick = async () => {
    try {
        const track = stream?.getVideoTracks()[0];
        if (!track) return;
        await track.applyConstraints({ advanced: [{ torch: !torch }] });
        torch = !torch;
        $('torch').setAttribute('aria-pressed', String(torch));
    } catch (e) { status(e.message || String(e)); }
};
$('capture').onclick = () => { try { capture(frame()); } catch (e) { status(e.message); } };
$('close-capture').onclick = discard;
$('rescan').onclick = () => { if (last) capture(last); };
$('import').onclick = $('import-idle').onclick = () => $('file').click();
$('file').onchange = async e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try { await capture(await loadImage(file)); } catch (err) { status(err.message || String(err)); }
};
$('details-toggle').onclick = () => showDetails($('details').hidden);
$('details-close').onclick = () => showDetails(false);
$('copy').onclick = async () => {
    try { await navigator.clipboard.writeText($('text').value); $('copy').textContent = 'Copied'; }
    catch { $('text').select(); }
    setTimeout(() => { $('copy').textContent = 'Copy text'; }, 1200);
};
$('help').onclick = () => openPanel('help-panel');
$('settings').onclick = () => openPanel('settings-panel');
$('backdrop').onclick = closePanel;
document.querySelectorAll('[data-close]').forEach(button => { button.onclick = closePanel; });
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (panel) closePanel(); else if (!$('details').hidden) showDetails(false); else if (last) discard(); } });
$('backend').onchange = () => { backend = null; $('runtime').textContent = 'Backend will be checked before scanning.'; };
$('verify').onclick = async () => {
    if (!last) pauseLive();
    $('verify').disabled = true;
    $('download').disabled = true;
    $('bench').textContent = 'Running real recognition checks…';
    try {
        const s = settings();
        benchmark = await withWork(() => runBenchmark(s, rows => { $('bench').textContent = JSON.stringify(rows, null, 2); }));
        $('download').disabled = false;
    } finally { $('verify').disabled = false; backend = null; if (!panel && !last) resumeLive(); }
};
$('download').onclick = () => {
    if (!benchmark) return;
    const u = URL.createObjectURL(new Blob([JSON.stringify(benchmark, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = u; a.download = 'scanlens-benchmark.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
};
window.addEventListener('pagehide', stopCamera);
document.addEventListener('visibilitychange', () => { if (document.hidden && !last) pauseLive(); else if (!document.hidden && !last) resumeLive(); });
gpuInfo().then(s => { $('device').textContent = s; });
render();
if (import.meta.env.PROD && 'serviceWorker' in navigator && !new URLSearchParams(location.search).has('debug'))
    navigator.serviceWorker.register('/sw.js').catch(console.error);
