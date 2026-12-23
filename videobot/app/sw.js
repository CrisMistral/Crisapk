/* VideoBot · la app del móvil sin conexión.
   Red primero (así siempre llega la última versión) y, si no hay red, la copia guardada.
   Solo guarda los archivos de la propia app: lo que va a Google (tus vídeos, tus datos) no pasa
   por aquí ni se guarda. */
const CACHE = 'videobot-app-1';
const BASE = ['./', 'manifest.webmanifest', 'icono-192.png', 'icono-512.png', 'icono-180.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(BASE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith('videobot-app-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const r = e.request;
  const url = new URL(r.url);
  if (r.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith(new URL('./', self.location).pathname)) return;
  const navegar = r.mode === 'navigate';
  e.respondWith(
    fetch(r)   // (a una navegación no se le pueden poner opciones: el servidor ya dice «sin caché»)
      .then((resp) => {
        // la página se guarda como «./» solo si es la página (HTML); lo demás, con su nombre
        const html = /text\/html/.test(resp.headers.get('content-type') || '');
        if (resp.ok && (!navegar || html)) {
          const copia = resp.clone();
          caches.open(CACHE).then((c) => c.put(navegar ? './' : r, copia));
        }
        return resp;
      })
      .catch(() => caches.match(navegar ? './' : r).then((g) => g || Response.error()))
  );
});
