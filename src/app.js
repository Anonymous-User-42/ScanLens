import { canvas, loadImage, scan, signature, drawOutlines, verifyBackend, previewTransform, rotateImage, straightenImage } from './scanner.js';
import { gpuInfo } from './engine.js';
import { reliableItems, frameDifference, stabilize, gpuRuntime } from './quality.js';
import { runBenchmark } from './benchmark.js';
import { fitSize } from './filters.js';

const $ = id => document.getElementById(id);
const video = $('video'), overlay = $('overlay'), result = $('result');
let stream = null, facing = 'environment', starting = false, torch = false;
let last = null, work = null, timer = null, epoch = 0, backend = null;
let tracked = [], shownSignature = null, benchmark = null, panel = null;
let overlayFrame = null, motionChecks = 0, lastResult = null, liveInput = null;
let mirrored = false, corners = null, filterOnOpen = null;
const status = message => { $('status').textContent = message; };
const settings = () => ({ mode: $('mode').value, backend: $('backend').value, filter: $('filter').value, quality: Number($('quality').value) });

function clearOverlay()
{
    overlay.hidden = true;
    shownSignature = null;
    overlayFrame = null;
    tracked = [];
    motionChecks = 0;
}

function pauseLive()
{
    epoch++;
    clearTimeout(timer);
    clearOverlay();

}

function render()
{
    const captured = !!last;
    video.classList.toggle('mirrored', mirrored);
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

function showDetails(open)
{
    $('details').hidden = !open;
    $('details-toggle').setAttribute('aria-expanded', String(open));
    $('chevron').textContent = open ? '⌄' : '⌃';
}

function pulse(id)
{
    const el = $(id);
    el.classList.remove('pulse');
    void el.offsetWidth;
    el.classList.add('pulse');
}

function frame(maxSide = Infinity)
{
    if (!stream || !video.videoWidth) throw Error('Camera is not ready');
    const [w, h] = fitSize(video.videoWidth, video.videoHeight, maxSide);
    const c = canvas(w, h);
    c.getContext('2d').drawImage(video, 0, 0, w, h);
    return c;
}

async function startCamera()
{
    if (starting || stream) return;
    starting = true;
    try
    {
        if (!navigator.mediaDevices?.getUserMedia) throw Error('Camera requires localhost or trusted HTTPS.');
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } }, audio: false });
        video.srcObject = stream;
        render();
        await video.play();
        const track = stream.getVideoTracks()[0];
        const actualFacing = track.getSettings?.().facingMode;
        if (actualFacing === 'user' || actualFacing === 'environment') facing = actualFacing;
        mirrored = actualFacing ? actualFacing === 'user' : facing === 'user' || /front|selfie|facetime|integrated|webcam/i.test(track.label);
        if (track.getCapabilities?.().focusMode?.includes('continuous'))
            await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
        render();
        status('Camera ready');
        resumeLive();
    } catch (e) { stopCamera(); status(e.message || String(e)); }
    finally { starting = false; }
}

function stopCamera()
{
    pauseLive();
    stream?.getTracks().forEach(track => track.stop());
    stream = null;
    liveInput = null;
    $('live-input').width = 0;
    video.srcObject = null;
    torch = false;
    mirrored = false;
    render();
}

async function withWork(fn)
{
    while (work) await work.catch(() => {});
    const job = Promise.resolve().then(fn);
    work = job;
    try { return await job; }
    finally { if (work === job) work = null; }
}

async function resolveBackend(s, notify)
{
    if (backend?.requested === s.backend) return backend;
    const choice = await verifyBackend(s.backend, notify);
    backend = { ...choice, requested: s.backend };
    $('runtime').textContent = choice.reason;
    return backend;
}

function resumeLive()
{
    pauseLive();
    if (!stream || last || panel || document.hidden) return;
    if (settings().backend === 'wasm') { status('CPU mode · capture to scan'); return; }
    const token = epoch;
    withWork(async () =>
    {
        if (token !== epoch) return;
        const choice = await resolveBackend(settings(), message => { if (token === epoch) status(message); });
        if (token !== epoch) return;
        if (!choice.live) { status('CPU mode · capture to scan'); return; }
        status('Live scanning');
        timer = setTimeout(() => liveLoop(token), 0);
    }).catch(e => { if (token === epoch) status(e.message || String(e)); });
}

async function liveLoop(token)
{
    if (token !== epoch || !stream || last || panel) return;
    if (work) { timer = setTimeout(() => liveLoop(token), 100); return; }
    try
    {
        await withWork(async () =>
        {
            if (token !== epoch) return;
            const s = { ...settings(), backend: 'webgpu' };
            const width = video.videoWidth, height = video.videoHeight;
            const image = frame(s.quality), fingerprint = signature(image);
            const r = await scan(image, s, true);
            if (token !== epoch) return;
            if (s.mode !== 'codes' && !gpuRuntime(r.runtime)) throw Error('GPU provider changed during inference');
            liveInput = r;
            if (width !== video.videoWidth || height !== video.videoHeight || frameDifference(fingerprint, signature(video)) > 20)
            {
                if (++motionChecks >= 2) clearOverlay();
                status('Hold steady');
                return;
            }
            motionChecks = 0;
            if (overlayFrame && (overlayFrame.width !== r.canvas.width || overlayFrame.height !== r.canvas.height))
                clearOverlay();
            tracked = stabilize(tracked, reliableItems(r.items), r.codes);
            const items = tracked.filter(p => p.visible && p.type === 'text').map(p => p.value);
            const codes = tracked.filter(p => p.visible && p.type === 'code').map(p => p.value);
            if (!items.length && !codes.length)
            {
                overlay.hidden = true;
                overlayFrame = null;
                shownSignature = null;
                status('Looking for readable text or codes');
                return;
            }
            overlayFrame = { width: r.canvas.width, height: r.canvas.height, items, codes };
            shownSignature = fingerprint;
            drawLive();
            status(`${items.length} text regions · ${codes.length} codes`);
        });
    }
    catch (e)
    {
        if (token !== epoch) return;
        pauseLive();
        backend = settings().backend === 'auto' ? { requested: 'auto', backend: 'wasm', live: false, reason: `GPU error: ${e.message}` } : null;
        $('runtime').textContent = e.message || String(e);
        status(backend ? 'GPU failed · capture using CPU' : 'GPU failed · select CPU in Settings');
        return;
    }
    if (token === epoch) timer = setTimeout(() => liveLoop(token), 120);
}

function drawLive()
{
    if (!overlayFrame || !stream || last) return;
    const { width, height, items, codes } = overlayFrame;
    const rect = video.getBoundingClientRect();
    if (!rect.width || !rect.height || !video.videoWidth) return;
    overlay.width = Math.round(rect.width);
    overlay.height = Math.round(rect.height);
    const project = previewTransform(overlay.width, overlay.height, video.videoWidth, video.videoHeight, mirrored);
    drawOutlines(overlay.getContext('2d'), items, codes,
        ([x, y]) => project([x * video.videoWidth / width, y * video.videoHeight / height]), true);
    overlay.hidden = false;
}

setInterval(() =>
{
    if (!shownSignature || !stream || last || !video.videoWidth) return;
    if (frameDifference(shownSignature, signature(video)) > 20)
    {
        if (++motionChecks >= 2)
        {
            clearOverlay();
            status('Hold steady');
        }
    }
    else motionChecks = 0;
}, 240);
window.addEventListener('resize', drawLive);
video.addEventListener('resize', clearOverlay);
if (typeof ResizeObserver !== 'undefined') new ResizeObserver(drawLive).observe($('view'));

function displayCapture(image, r = null)
{
    result.width = r ? r.canvas.width : image.width;
    result.height = r ? r.canvas.height : image.height;
    const ctx = result.getContext('2d');
    ctx.drawImage(r?.canvas || image, 0, 0, result.width, result.height);
    if (r) drawOutlines(ctx, reliableItems(r.items), r.codes);
    const items = r ? reliableItems(r.items) : [], codes = r?.codes || [];
    $('text').value = items.map(item => item.text).join('\n');
    $('copy').disabled = !items.length;
    $('codes').replaceChildren(...codes.map(code =>
    {
        const li = document.createElement('li');
        li.textContent = `${code.format}: ${code.text}`;
        return li;
    }));
    if (!codes.length) $('codes').textContent = 'No codes detected';
    $('summary').textContent = r ? `${items.length} text regions · ${codes.length} codes — Details` : 'Scanning image…';
    $('result-note').textContent = r ? (items.length || codes.length ? 'Review extracted content before using it.' : 'No reliable result. Try better lighting, focus or a different filter.') : 'Recognition in progress.';
    $('timing').textContent = r ? `${r.totalMs.toFixed(0)} ms · ${r.runtime?.detProvider || 'Code decoder'} · ${filterName(r.filter)}` : '';
}

async function capture(image)
{
    pauseLive();
    corners = null;
    result.classList.remove('select-corners');
    lastResult = null;
    last = image;
    const token = epoch;
    showDetails(false);
    render();
    displayCapture(image);
    pulse('close-capture');
    status('Scanning captured image…');
    $('rescan').disabled = $('rotate').disabled = $('straighten').disabled = true;
    try
    {
        await withWork(async () =>
        {
            if (token !== epoch) return;
            const s = settings();
            const notify = message => { if (token === epoch) status(message); };
            const choice = s.mode === 'codes' ? { backend: s.backend } : await resolveBackend(s, notify);
            if (token !== epoch) return;
            let r;
            try
            {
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
            lastResult = r;
            displayCapture(image, r);
            status(`Capture ready · ${filterName(r.filter)}`);
            pulse('details-toggle');
        });
    }
    catch (e)
    {
        if (token === epoch)
        {
            status(e.message || String(e));
            $('summary').textContent = 'Scan failed — Details';
            $('result-note').textContent = e.message || String(e);
            if (settings().mode === 'both')
            {
                try
                {
                    const codes = await withWork(() => scan(image, { ...settings(), mode: 'codes' }));
                    if (token === epoch)
                    {
                        lastResult = codes;
                        displayCapture(image, codes);
                        $('result-note').textContent = `Text recognition failed: ${e.message || e}. Code results remain available.`;
                        status('Text unavailable · code scan complete');
                    }
                } catch (err) { console.error(err); }
            }
        }
    } finally { if (token === epoch) $('rescan').disabled = $('rotate').disabled = $('straighten').disabled = false; }
}

function discard()
{
    pauseLive();
    last = null;
    lastResult = null;
    corners = null;
    result.classList.remove('select-corners');
    $('rescan').disabled = $('rotate').disabled = $('straighten').disabled = false;
    render();
    if (stream) resumeLive(); else status('Ready');
}

function openPanel(id)
{
    if (!last) pauseLive();
    panel = id;
    if (id === 'settings-panel')
    {
        filterOnOpen = settings().filter;
        showLiveInput();
    }
    $(id).hidden = false;
    $('backdrop').hidden = false;
}

function closePanel()
{
    if (!panel) return;
    const rescan = panel === 'settings-panel' && last && filterOnOpen !== settings().filter;
    $(panel).hidden = true;
    $('backdrop').hidden = true;
    panel = null;
    if (rescan) capture(last);
    else if (!last) resumeLive();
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
    try
    {
        const track = stream?.getVideoTracks()[0];
        if (!track) return;
        await track.applyConstraints({ advanced: [{ torch: !torch }] });
        torch = !torch;
        $('torch').setAttribute('aria-pressed', String(torch));
    } catch (e) { status(e.message || String(e)); }
};
$('capture').onclick = () => { try { capture(frame()); } catch (e) { status(e.message); } };
$('close-capture').onclick = () =>
{
    if (corners) cancelCorners();
    else discard();
};
$('rescan').onclick = () => { if (last) capture(last); };
$('rotate').onclick = () => { if (last) capture(rotateImage(last)); };
$('straighten').onclick = () =>
{
    if (!last || $('rescan').disabled) return;
    corners = [];
    showDetails(false);
    result.classList.add('select-corners');
    displayCapture(last, lastResult);
    status('Select top-left, top-right, bottom-right, bottom-left');
};
function cancelCorners()
{
    corners = null;
    result.classList.remove('select-corners');
    displayCapture(last, lastResult);
    status('Capture ready');
}
result.addEventListener('click', e =>
{
    if (!corners || !last) return;
    const rect = result.getBoundingClientRect();
    const scale = Math.min(rect.width / result.width, rect.height / result.height);
    const x = (e.clientX - rect.left - (rect.width - result.width * scale) / 2) / scale;
    const y = (e.clientY - rect.top - (rect.height - result.height * scale) / 2) / scale;
    if (x < 0 || y < 0 || x >= result.width || y >= result.height) return;
    corners.push([x * last.width / result.width, y * last.height / result.height]);
    const ctx = result.getContext('2d');
    ctx.fillStyle = '#88e5c6';
    ctx.beginPath();
    ctx.arc(x, y, Math.max(5, result.width / 100), 0, Math.PI * 2);
    ctx.fill();
    if (corners.length < 4)
    {
        status(`Corner ${corners.length}/4 selected`);
        return;
    }
    try { capture(straightenImage(last, corners)); }
    catch (err) { cancelCorners(); status(err.message); }
});
function filterName(value)
{
    return Array.from($('filter').options).find(o => o.value === value)?.textContent || value;
}
function showLiveInput()
{
    const preview = $('live-input');
    preview.hidden = !liveInput;
    $('live-input-note').textContent = liveInput ? `Last live recognition input · ${filterName(liveInput.filter)}` : 'No live recognition input yet.';
    if (!liveInput) return;
    preview.width = liveInput.canvas.width;
    preview.height = liveInput.canvas.height;
    preview.getContext('2d').drawImage(liveInput.canvas, 0, 0);
}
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
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (panel) closePanel(); else if (!$('details').hidden) showDetails(false); else if (corners) cancelCorners(); else if (last) discard(); } });
$('backend').onchange = () => { backend = null; $('runtime').textContent = 'Backend will be checked before scanning.'; };
$('verify').onclick = async () => {
    if (!last) pauseLive();
    $('verify').disabled = true;
    $('download').disabled = true;
    $('bench').textContent = 'Running real recognition checks…';
    try
    {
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
