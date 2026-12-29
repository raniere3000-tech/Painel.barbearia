// Service worker da TH Artes: deixa o app abrir rápido e mostrar as telas mesmo sem internet.
// Só guarda arquivos do próprio site. Nada do banco (Supabase) é guardado aqui.
const VERSAO = 'th-artes-v2';
const BASE = [
  'app.html', 'agendar.html', 'painel.html', 'index.html',
  'css/estilo.css', 'css/agenda.css',
  'js/agenda/config.js', 'js/agenda/comum.js', 'js/agenda/legal.js', 'js/agenda/agendar.js',
  'js/agenda/app.js', 'js/agenda/conta-google.js', 'js/agenda/pwa.js', 'js/agenda/painel.js', 'js/agenda/painel-th.js',
  'vendor/supabase-2.45.4.js', 'fonts/rokkitt.woff2', 'fonts/libre-franklin.woff2',
  'img/logo-128.webp', 'img/logo-320.webp', 'img/sprite.svg', 'img/divisor.webp', 'img/favicon-192.png',
];

self.addEventListener('install', (ev) => {
  ev.waitUntil(caches.open(VERSAO).then((c) => c.addAll(BASE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (ev) => {
  ev.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k !== VERSAO).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (ev) => {
  const req = ev.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return; // banco e sites externos: direto na rede
  if (url.pathname.endsWith('.mp4')) return; // vídeo da abertura: sem cache aqui
  if (req.mode === 'navigate') {
    // Páginas: tenta a rede (sempre a versão nova); sem internet, usa a cópia guardada.
    ev.respondWith(fetch(req).then((r) => {
      const copia = r.clone();
      caches.open(VERSAO).then((c) => c.put(req, copia));
      return r;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('app.html'))));
    return;
  }
  // Arquivos (css, js, fontes, imagens): usa a cópia e atualiza por trás.
  ev.respondWith(caches.match(req).then((guardado) => {
    const rede = fetch(req).then((r) => {
      if (r.ok) { const copia = r.clone(); caches.open(VERSAO).then((c) => c.put(req, copia)); }
      return r;
    }).catch(() => guardado);
    return guardado || rede;
  }));
});
