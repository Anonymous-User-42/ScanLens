import { enhance, cropRect, fitSize, cer } from './filters.js';
import { recognize, decode, gpuInfo } from './engine.js';

const $ = id => document.getElementById(id),
      video = $('video'),
      result = $('result');

let stream = null, facing = 'environment', live = false,
    busy = false, timer = null, last = null,
    benchmark = null, session = 0;

const status = s => $('status').textContent = s;

const settings = () =>
({
  mode: $('mode').value,
  backend: $('backend').value,
  filter: $('filter').value,
  quality: Number($('quality').value),
  roi: $('roi').checked
});

function canvas(w, h)
{
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function stopLive()
{
  live = false;
  session++;
  clearTimeout(timer);
  $('live').textContent = 'Start live scan';
}

function stopCamera()
{
  stopLive();
  stream?.getTracks().forEach(t => t.stop());
  stream = null;
  video.srcObject = null;
  $('camera').textContent = 'Start camera';
  $('guide').hidden = true;
}

async function startCamera()
{
  if (!navigator.mediaDevices?.getUserMedia)
    throw Error('Camera requires trusted HTTPS or localhost. See README.');

  stream = await navigator.mediaDevices.getUserMedia(
  {
    video:
    {
      facingMode: { ideal: facing },
      width: { ideal: 1920 },
      height: { ideal: 1080 }
    },
    audio: false
  });

  video.srcObject = stream;

  try
  {
    await video.play();
  }
  catch (e)
  {
    stopCamera();
    throw e;
  }

  video.parentElement.style.aspectRatio = `${video.videoWidth} / ${video.videoHeight}`;
  $('camera').textContent = 'Stop camera';
  $('guide').hidden = !$('roi').checked;
}

function frame(s)
{
  if (!stream || !video.videoWidth)
    throw Error('Start the camera first.');

  const [x, y, w, h] = cropRect(video.videoWidth, video.videoHeight, s.roi);
  const c = canvas(w, h);

  c.getContext('2d').drawImage(video, x, y, w, h, 0, 0, w, h);
  return c;
}

async function loadImage(blob)
{
  const u = URL.createObjectURL(blob);

  try
  {
    const im = new Image();
    im.src = u;
    await im.decode();

    const [w, h] = fitSize(im.naturalWidth, im.naturalHeight, 2400);
    const c = canvas(w, h);

    c.getContext('2d').drawImage(im, 0, 0, w, h);
    return c;
  }
  finally
  {
    URL.revokeObjectURL(u);
  }
}

function outline(ctx, points, color)
{
  if (!points?.length) return;

  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, ctx.canvas.width / 500);
  ctx.beginPath();

  points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));

  if (points.length > 2) ctx.closePath();
  ctx.stroke();

  if (points.length === 1)
  {
    ctx.strokeRect(points[0][0] - 5, points[0][1] - 5, 10, 10);
  }
}

async function scan(source, s, isLive = false, show = true)
{
  const start = performance.now();
  const [w, h] = fitSize(source.width, source.height, isLive ? s.quality : 1600);
  const c = canvas(w, h),
        ctx = c.getContext('2d', { willReadFrequently: true });

  ctx.drawImage(source, 0, 0, w, h);

  const t = performance.now();

  if (s.filter !== 'original')
  {
    const image = ctx.getImageData(0, 0, w, h);
    image.data.set(enhance(image.data, w, h, s.filter));
    ctx.putImageData(image, 0, 0);
  }

  const prep = performance.now() - t;
  const code = s.mode === 'text' ? { codes: [], ms: 0 } : decode(c);

  if (show)
  {
    result.width = w;
    result.height = h;

    const d = result.getContext('2d');
    d.drawImage(c, 0, 0);

    code.codes.forEach(r => outline(d, r.points, '#007bff'));

    $('codes').replaceChildren(...code.codes.map(r =>
    {
      const li = document.createElement('li');
      li.textContent = `${r.format}: ${r.text}`;
      return li;
    }));

    $('text').value = '';
  }

  const ocr = s.mode === 'codes'
    ? { text: '', items: [], ms: 0, runtime: null }
    : await recognize(c, s.backend, isLive, show ? status : () => { });

  const total = performance.now() - start;

  if (show)
  {
    const d = result.getContext('2d');

    ocr.items.forEach(r => outline(d, r.poly, r.score < .7 ? '#e69b00' : '#00b56a'));

    $('text').value = ocr.text;
    $('timing').textContent = `Enhancement ${prep.toFixed(1)} ms · OCR ${ocr.ms.toFixed(1)} ms · Codes ${code.ms.toFixed(1)} ms · Total ${total.toFixed(1)} ms`;

    $('runtime').textContent = ocr.runtime
      ? `Runtime: ${JSON.stringify(ocr.runtime)} · ${ocr.items.length} lines`
      : 'Barcode only (OCR not run)';

    status(`Scan complete: ${ocr.items.length} text lines, ${code.codes.length} codes.`);
  }

  return {
    text: ocr.text,
    codes: code.codes.map(({ text, format }) => ({ text, format })),
    runtime: ocr.runtime,
    metrics: ocr.metrics,
    preprocessMs: prep,
    ocrMs: ocr.ms,
    codeMs: code.ms,
    totalMs: total
  };
}

async function exclusive(fn)
{
  if (busy)
  {
    status('Recognition is busy. Try after current frame finishes.');
    return;
  }

  busy = true;

  try
  {
    await fn();
  }
  catch (e)
  {
    console.error(e);
    status(`Error: ${e.message || e}`);
  }
  finally
  {
    busy = false;
  }
}

function liveLoop(token)
{
  if (!live || token !== session) return;

  if (!busy)
  {
    busy = true;
    const s = settings();

    Promise.resolve()
      .then(() =>
      {
        last = frame(s);
        return scan(last, s, true);
      })
      .catch(e =>
      {
        console.error(e);
        stopLive();
        status(`Live scan error: ${e.message || e}`);
      })
      .finally(() =>
      {
        busy = false;

        if (live && token === session)
          timer = setTimeout(() => liveLoop(token), s.mode === 'codes' ? 100 : 150);
      });
  }
  else
    timer = setTimeout(() => liveLoop(token), 100);
}

$('camera').onclick = () =>
{
  if (stream)
  {
    stopCamera();
    return;
  }

  exclusive(startCamera);
};

$('switch').onclick = () => exclusive(async () =>
{
  stopCamera();
  facing = facing === 'environment' ? 'user' : 'environment';
  await startCamera();
});

$('roi').onchange = () =>
{
  $('guide').hidden = !stream || !$('roi').checked;
};

$('live').onclick = () =>
{
  if (live)
  {
    stopLive();
    return;
  }

  if (!stream)
  {
    status('Start camera first.');
    return;
  }

  live = true;
  $('live').textContent = 'Stop live scan';
  liveLoop(++session);
};

$('capture').onclick = () =>
{
  stopLive();

  exclusive(async () =>
  {
    const s = settings();
    last = frame(s);
    await scan(last, s);
  });
};

$('rescan').onclick = () =>
{
  stopLive();

  exclusive(async () =>
  {
    if (!last) throw Error('No image to rescan');
    await scan(last, settings());
  });
};

for (const id of ['file', 'photo'])
  $(id).onchange = e =>
  {
    const f = e.target.files[0];
    e.target.value = '';

    if (!f) return;
    stopLive();

    exclusive(async () =>
    {
      last = await loadImage(f);
      await scan(last, settings());
    });
  };

$('copy').onclick = async () =>
{
  try
  {
    await navigator.clipboard.writeText($('text').value);
    status('Copied text.');
  }
  catch (e)
  {
    $('text').select();
    status('Select and copy the text manually.');
  }
};

$('verify').onclick = () =>
{
  stopLive();

  exclusive(async () =>
  {
    const s = { ...settings(), roi: false, filter: 'original' };
    const text = 'COMPUTER VISION\nCPS843 OCR SCANNER\nThe quick brown fox\njumps over the lazy dog.\n1234567890';

    const cases = [
      ['qr.png', 'codes', 'CPS843-QR-TEST'],
      ['barcode.png', 'codes', '5901234123457'],
      ['text.png', 'text', text],
      ['text_low_light.png', 'text', text],
      ['text_blur.png', 'text', text]
    ];

    benchmark = [];
    $('download').disabled = true;
    $('bench').textContent = 'Running real sample checks…';

    for (const [name, mode, expected] of cases)
    {
      try
      {
        const res = await fetch(`/samples/${name}`);

        if (!res.ok) throw Error(`Sample ${res.status}`);

        const image = await loadImage(await res.blob());
        const r = await scan(image, { ...s, mode }, false, false);
        const error = mode === 'text' ? cer(expected, r.text) : null;

        benchmark.push(
        {
          name,
          expected,
          backend: s.backend,
          ...r,
          cer: error,
          pass: mode === 'codes'
            ? r.codes.some(c => c.text === expected)
            : error <= .05
        });
      }
      catch (e)
      {
        benchmark.push({ name, pass: false, error: String(e) });
      }

      $('bench').textContent = JSON.stringify(benchmark, null, 2);
    }

    $('download').disabled = false;

    status(benchmark.every(x => x.pass)
      ? 'Benchmark passed (printed OCR target CER ≤ 5%).'
      : 'Benchmark found failures; inspect actual results.');
  });
};

$('download').onclick = () =>
{
  if (!benchmark) return;

  const u = URL.createObjectURL(new Blob([JSON.stringify(benchmark, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');

  a.href = u;
  a.download = 'scanlens-benchmark.json';
  a.click();

  setTimeout(() => URL.revokeObjectURL(u), 1000);
};

window.addEventListener('pagehide', stopCamera);

document.addEventListener('visibilitychange', () =>
{
  if (document.hidden) stopCamera();
});

gpuInfo().then(s => $('device').textContent = s);

if (import.meta.env.PROD && 'serviceWorker' in navigator)
  navigator.serviceWorker.register('/sw.js').catch(console.error);