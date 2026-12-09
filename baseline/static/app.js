"use strict";
const $ = id => document.getElementById(id);
const video = $("video");
let stream = null, facing = "environment", live = false, busy = false;
let cameraStarting = false, generation = 0, lastImage = null, installPrompt = null;
let timer = null;

function status(message) 
{ 
  $("status").textContent = message; 
}

function controls() 
{
  const ready = !!stream && video.readyState >= 2;
  $("camera").disabled = cameraStarting;
  $("camera").textContent = stream ? "Stop camera" : "Start camera";
  $("flip").disabled = !stream || cameraStarting || busy || live;
  $("capture").disabled = !ready || busy || live;
  $("live").disabled = !ready || (busy && !live);
  $("live").textContent = live ? "Stop live scan" : "Start live scan";
  for (const id of ["file", "photo", "mode", "method"]) 
    $(id).disabled = busy || live;

  $("rescan").disabled = !lastImage || busy || live;
}

function stopLive() 
{
  live = false; 
  generation++; 
  clearTimeout(timer); 
  timer = null;
  controls();
}

function stopCamera() 
{
  stopLive();
  if (stream) 
    stream.getTracks().forEach(track => track.stop());

  stream = null; 
  video.srcObject = null; 
  video.hidden = true;
  controls();
}

async function startCamera() 
{
  if (!navigator.mediaDevices?.getUserMedia) 
    {
      status("Camera unavailable here. Use localhost, trusted HTTPS, or import a photo."); return;
    }

  cameraStarting = true; 
  controls();
  try 
  {
    stream = await navigator.mediaDevices.getUserMedia(
      {
        audio: false,
        video: 
        { 
          facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } 
        }
      });

    video.srcObject = stream; 
    video.hidden = false;
    await video.play(); 
    status("Camera ready.");
  } 
  catch (error) 
  { 
    stopCamera(); 
    status("Camera error: " + error.message); 
  }
  finally 
  { 
    cameraStarting = false; 
    controls(); 
  }

}

function frameBlob() 
{
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 1280 / Math.max(video.videoWidth, video.videoHeight));
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Could not capture frame")), "image/jpeg", 0.9));
}

function display(result, elapsed) 
{
  $("preview").src = result.preview; 
  $("preview").hidden = false;
  $("text").value = result.text;
  $("codes").replaceChildren();
  for (const code of result.codes) 
    {
      const li = document.createElement("li");
      li.textContent = code.format + ": " + code.text; // Never execute or navigate to decoded text.
      $("codes").append(li);
    }

  if (!result.codes.length) 
    { 
      const li = document.createElement("li"); 
      li.textContent = "No codes detected."; 
      $("codes").append(li); 
    }

  $("decoder").textContent = result.decoder || "Code decoding not requested.";
  const t = result.timing;
  $("timing").textContent = `Preprocessing: ${t.preprocessing_ms} ms · OCR: ${t.ocr_ms ?? "—"} ms · Codes: ${t.code_ms ?? "—"} ms · Server scan: ${t.total_ms} ms · Request: ${Math.round(elapsed)} ms`;
  if (result.mode !== "codes") 
    refreshHealth();

  status(`Scan complete: ${result.words.length} words, ${result.codes.length} codes.`);
}

async function scanImage(getImage, token = generation) 
{
  if (busy) 
    return false;

  busy = true; 
  controls(); 
  status("Scanning… (first OCR scan may download weights)");
  try 
  {
    const blob = await getImage();
    if (token !== generation) return false;
    lastImage = blob;
    const params = new URLSearchParams(
      { 
        mode: $("mode").value, 
        method: $("method").value 
      }
    );

    const start = performance.now();
    const response = await fetch("/api/scan?" + params, { method: "POST", body: blob, cache: "no-store" });
    const data = await response.json();
    
    if (token !== generation) return false; // Ignore late results after stopping.
    if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Scan failed");
    display(data, performance.now() - start);
    return true;
  } 
  catch (error) 
  {
    if (token === generation) 
      {
        $("preview").hidden = true; 
        $("text").value = "";
        $("codes").replaceChildren(); 
        $("timing").textContent = "";
        $("decoder").textContent = "";
        status("Scan error: " + error.message); 
        refreshHealth();
      }

    return false;
  } 
  finally 
  { 
    busy = false; 
    controls(); 
  }
}

async function liveStep(token) 
{
  if (!live || token !== generation || !stream) 
    return;

  const success = await scanImage(frameBlob, token);
  if (!live || token !== generation) 
    return;

  if (!success) 
    { 
      stopLive(); 
      return; 
    }

  // No next frame is sent until the previous result returns.
  timer = setTimeout(() => liveStep(token), $("mode").value === "codes" ? 150 : 400);
}

$("camera").onclick = () => 
  { 
    if (stream) 
      { 
        stopCamera(); 
        status("Camera stopped."); 
      } 
      else 
        startCamera(); 
  };

$("flip").onclick = async () => 
  { 
    stopCamera(); 
    facing = facing === "environment" ? "user" : "environment"; 
    await startCamera(); 
  };

video.onloadeddata = controls;
$("capture").onclick = () => scanImage(frameBlob);
$("live").onclick = () => 
  {
    if (live) 
      { 
        stopLive(); 
        status("Live scan stopped."); 
      }
    else 
      { 
        live = true; 
        controls(); 
        liveStep(++generation); 
      }
  };

for (const id of ["file", "photo"]) $(id).onchange = event => 
  {
    const file = event.target.files[0]; 
    event.target.value = "";
    if (file) 
      scanImage(() => Promise.resolve(file));
  };

$("rescan").onclick = () => scanImage(() => Promise.resolve(lastImage));
$("copy").onclick = async () => 
  {
    try 
    { 
      await navigator.clipboard.writeText($("text").value); 
      status("Text copied."); 
    }
    catch 
    { 
      $("text").select(); 
      status("Select and copy the text manually."); 
    }
  };

window.addEventListener("pagehide", stopCamera);
document.addEventListener("visibilitychange", () => 
  { 
    if (document.hidden && stream) 
      { 
        stopCamera(); 
        status("Camera stopped while app was hidden."); 
      } 
  });

window.addEventListener("beforeinstallprompt", event => 
  { 
    event.preventDefault(); 
    installPrompt = event; 
    $("install").hidden = false; 
  });

$("install").onclick = async () => 
  { 
    if (installPrompt) 
      { 
        await installPrompt.prompt(); 
        installPrompt = null; 
        $("install").hidden = true; 
      } 
  };

if ("serviceWorker" in navigator) 
  navigator.serviceWorker.register("/sw.js").catch(console.warn);

$("security").hidden = !!navigator.mediaDevices?.getUserMedia;

function refreshHealth() 
{
  return fetch("/api/health", { cache: "no-store" }).then(r => 
    {  
      if (!r.ok) 
        throw new Error(); 
      return r.json();
    }).then(data => 
      {
        const installed = data.tensorflow_installed && data.doctr_installed && data.tf2onnx_installed && data.tf_keras_installed;
        const ocrStatus = !installed ? "missing dependencies" : data.ocr_verified ? "inference completed" : "not yet verified";
        $("connection").textContent = "Server connected · OCR " + ocrStatus + " · " + (data.zxing_installed ? "ZXing installed" : "QR-only fallback");
      }).catch(() => 
        { 
          $("connection").textContent = "Server unavailable. Start Python and reload this page."; 
        });
}

refreshHealth();
controls();
