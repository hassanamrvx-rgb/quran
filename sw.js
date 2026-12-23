const SHELL = 'quran-shell-v34';
const AUDIO = 'quran-audio-v1';
const SHELL_FILES = [
    './', './index.html', './style.css', './app.js', './data.js',
    './adhkar.js', './prayer.js', './sections.js',
    './manifest.webmanifest',
    './icons/icon-192.png', './icons/icon-512.png', './icons/icon-maskable-512.png',
    './quls/112.png', './quls/113.png', './quls/114.png', './quls/kursi.png',
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(SHELL)
            // cache: 'reload' so a new shell version always pulls the real files
            // from the network instead of a stale copy from the HTTP cache.
            .then((cache) => cache.addAll(SHELL_FILES.map((u) => new Request(u, { cache: 'reload' }))))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== AUDIO).map((k) => caches.delete(k))))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.method !== 'GET') return;
    const url = new URL(request.url);

    if (url.origin === location.origin && /\/audio\/[a-z]+\/\d{3}\.mp3$/.test(url.pathname)) {
        event.respondWith(serveAudio(request));
        return;
    }
    if (request.mode === 'navigate') {
        event.respondWith(caches.match('./index.html').then((hit) => hit || fetch(request)));
        return;
    }
    if (url.origin === location.origin) {
        event.respondWith(caches.match(request).then((hit) => hit || fetch(request)));
    }
});

async function serveAudio(request) {
    const cache = await caches.open(AUDIO);
    const cached = await cache.match(request.url, { ignoreSearch: true });
    if (!cached) return new Response('', { status: 404, statusText: 'not downloaded' });

    const total = Number(cached.headers.get('content-length')) || 0;
    const range = request.headers.get('range');
    if (!range) {
        const headers = new Headers(cached.headers);
        headers.set('accept-ranges', 'bytes');
        return new Response(cached.body, { status: 200, headers });
    }

    const match = /bytes=(\d*)-(\d*)/.exec(range);
    const start = match && match[1] ? parseInt(match[1], 10) : 0;
    let end = match && match[2] ? parseInt(match[2], 10) : (total ? total - 1 : null);
    if (end !== null && total && end >= total) end = total - 1;

    const headers = new Headers();
    headers.set('content-type', 'audio/mpeg');
    headers.set('accept-ranges', 'bytes');
    if (total) {
        headers.set('content-range', `bytes ${start}-${end !== null ? end : total - 1}/${total}`);
        if (end !== null) headers.set('content-length', String(end - start + 1));
    }
    return new Response(sliceStream(cached.body, start, end), { status: 206, headers });
}

function sliceStream(body, start, end) {
    let pos = 0;
    return body.pipeThrough(new TransformStream({
        transform(chunk, ctrl) {
            const len = chunk.byteLength;
            const chunkStart = pos;
            const chunkEnd = pos + len - 1;
            pos += len;
            if (end !== null && chunkStart > end) return;
            if (chunkEnd < start) return;
            const from = Math.max(0, start - chunkStart);
            const to = end === null ? len : Math.min(len, end - chunkStart + 1);
            if (to > from) ctrl.enqueue(chunk.slice(from, to));
        },
    }));
}
