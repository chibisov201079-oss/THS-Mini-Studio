/**
 * THS Mini Studio v0.4 — Service Worker
 * СТРОГОЕ ОГРАНИЧЕНИЕ ОБЛАСТИ:
 * - Работает только внутри scope регистрации (например, /THS-Mini-Studio/).
 * - Управляет ТОЛЬКО кэшами с префиксом "ths-mini-studio-app-".
 * - НЕ затрагивает кэши RADAR LITE, ARGUS PRO и других приложений на том же домене.
 * - НЕ затрагивает IndexedDB ("ths-mini-studio") и пользовательские проекты.
 */
'use strict';

const CACHE_PREFIX = 'ths-mini-studio-app-';
const CACHE_VERSION = 'v1.4.2-pro-fix';
const CACHE_NAME = `${CACHE_PREFIX}${CACHE_VERSION}`;

const APP_SHELL = [
  './',
  './index.html',
  './styles.css?v=0.5',
  './ui.js?v=0.6.1',
  './core.js?v=0.5',
  './audio.js?v=0.5',
  './subtitles.js?v=0.5',
  './storage.js?v=0.5',
  './files.js?v=0.6.1',
  './mov.js?v=0.5',
  './export.js?v=0.5',
  './fflate.js',
  './timeline-ui.css?v=1.4.2',
  './video-timeline.js?v=1.4',
  './studio-video-media.js?v=1.4.2',
  './studio-social-export.js?v=1.3',
  './studio-video-export.js?v=1.3',
  './studio-video-bridge.js?v=1.4',
  './studio-voice-recorder.js?v=0.7',
  './studio-local-captions.js?v=1.3',
  './timeline-ui.js?v=1.4.2',
  './studio-montage-persistence.js?v=1.3',
  './studio-v06-shell.js?v=0.6.1',
  './timeline-v06-real.html',
  './timeline-ui.css',
  './video-timeline.js',
  './studio-video-media.js',
  './studio-video-export.js',
  './studio-social-export.js',
  './studio-beat-worker.js?v=1.4',
  './vendor/music-tempo/music-tempo.min.js',
  './vendor/music-tempo/LICENSE',
  './vendor/ffmpeg/ffmpeg.js',
  './vendor/ffmpeg/814.ffmpeg.js',
  './vendor/ffmpeg/LICENSE.txt',
  './studio-video-bridge.js',
  './studio-voice-recorder.js',
  './studio-local-captions.js',
  './timeline-ui.js',
  './manifest.json',
  './assets/ths-shield.png',
  './assets/icon-192.png',
  './assets/icon-512.png'
];

function isInsideStudioScope(url) {
  if (url.origin !== self.location.origin) return false;
  const scopePath = new URL(self.registration.scope).pathname;
  return url.pathname.startsWith(scopePath);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      // Activate only after the complete offline shell is available.
      await cache.addAll(APP_SHELL.map(asset=>new Request(asset,{cache:'reload'})));
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (!isInsideStudioScope(url)) return;

  const isAsset = /\.(png|jpg|jpeg|webp|svg|ico)$/i.test(url.pathname);

  if (isAsset) {
    // Cache-first для статических иконок и щита THS
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((resp) => {
          if (resp && resp.ok) {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return resp;
        });
      })
    );
    return;
  }

  // Network-first для HTML/JS/CSS: свежая версия при наличии сети и надёжный офлайн-фолбэк
  event.respondWith(
    fetch(request)
      .then((resp) => {
        if (resp && resp.ok) {
          const copy = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return resp;
      })
      .catch(async () => {
        const exact = await caches.match(request);
        if (exact) return exact;
        if (request.mode === 'navigate') {
          return (await caches.match('./index.html')) || (await caches.match('./'));
        }
        return new Response('Офлайн: ресурс не найден в кэше студии', { status: 503 });
      })
  );
});
