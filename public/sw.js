const CACHE = 'scanlens-v3.1-shell';

self.addEventListener('install', e => 
    e.waitUntil(caches.open(CACHE).then(c => c.addAll(['/', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png']))
    .then(() => self.skipWaiting()))
);

self.addEventListener('activate', e => 
    e.waitUntil(caches.keys().then(keys => Promise.all(keys
        .filter(k => k.startsWith('scanlens-') && k !== CACHE)
        .map(k => caches.delete(k)))).then(() => self.clients.claim())
    )
);

self.addEventListener('fetch', e => 
    { 
        const r = e.request; 
        if (r.method !== 'GET' || new URL(r.url).origin !== self.location.origin) 
            return; 
        e.respondWith(fetch(r).then(async res => 
            { 
                if (res.ok) 
                    { 
                        const c = await caches.open(CACHE); 
                        await c.put(r, res.clone()); 
                    } 
                    return res; 
                }
            ).catch(async () => 
                { 
                    const hit = await caches.match(r); 
                    if (hit) return hit; 
                    if (r.mode === 'navigate') 
                        return await caches.match('/') || Response.error(); 
                    return Response.error(); 
                }
            )
        ); 
    }
);
