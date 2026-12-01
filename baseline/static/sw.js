// Cache only the application shell, never user images or scan API responses.
const CACHE = "cps843-shell-v2";
const SHELL = ["/", "/static/style.css?v=1.1.0", "/static/app.js?v=1.1.0", "/static/manifest.webmanifest", "/static/icons/icon-192.png", "/static/icons/icon-512.png"];

self.addEventListener("install", event => 
  {
    event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(SHELL)).then(() => self.skipWaiting()));
  });

self.addEventListener("activate", event => 
  {
    event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith("cps843-shell-") && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()));
  });

self.addEventListener("fetch", event => 
  {
    const url = new URL(event.request.url);
    if (event.request.method !== "GET" || url.origin !== self.location.origin || !SHELL.includes(url.pathname + url.search)) 
      return;

    event.respondWith(fetch(event.request).then(async response => 
      {
        if (response.ok) 
          { 
            const copy = response.clone(); 
            try 
            { 
              const cache = await caches.open(CACHE); 
              await cache.put(event.request, copy); 
            } 
            catch { /* network result is still usable */ } }
        return response;
      }).catch(() => caches.match(event.request)));
  });
