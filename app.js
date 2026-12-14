(() => {
'use strict';

const Q = window.QURAN;
const surahs = Q.surahs;
const reciters = Q.reciters;
const AUDIO_CACHE = 'quran-audio-v1';
const SOURCE_TIMEOUT = 30000;
const LS = { reciter: 'qrn.reciter', continuous: 'qrn.continuous', last: 'qrn.last' };

const $ = (id) => document.getElementById(id);
const pad = (n) => String(n).padStart(3, '0');
const recOf = (id) => reciters.find((r) => r.id === id) || reciters[0];
const surahOf = (n) => surahs[n - 1];

const state = {
    reciter: localStorage.getItem(LS.reciter) || 'minshawi',
    continuous: localStorage.getItem(LS.continuous) !== '0',
    current: null,
    status: 'idle',
    query: '',
    place: 'all',
    downloaded: new Set(),
    busy: new Map(),
    queue: null,
    selectMode: false,
    selected: new Set(),
};

// أول سورة في كل جزء (الجزء رقم 1 لـ 30). السور بتتنزّل كاملة، فسور حدود الجزئين بتظهر في الاتنين.
const JUZ_STARTS = [1, 2, 2, 3, 4, 4, 5, 6, 7, 8, 9, 11, 12, 15, 17, 18, 21, 23, 25, 27, 29, 33, 36, 39, 41, 46, 51, 58, 67, 78];
const juzSurahs = (j) => {
    const from = JUZ_STARTS[j - 1];
    const to = j < 30 ? JUZ_STARTS[j] - 1 : 114;
    const out = [];
    for (let n = from; n <= to; n += 1) out.push(n);
    return out;
};
if (!recOf(state.reciter).id) state.reciter = 'minshawi';

const audio = $('audio');
const listEl = $('list');
const countEl = $('count');

/* ---------- media session: background playback + lock screen ---------- */

const hasMediaSession = 'mediaSession' in navigator;
const canSetPosition = hasMediaSession && typeof navigator.mediaSession.setPositionState === 'function';
let stoppedByUser = false;
let pausedByUser = false;
let lastPositionPush = 0;

function safeAction(name, handler) {
    if (!hasMediaSession) return;
    try { navigator.mediaSession.setActionHandler(name, handler); } catch (e) { /* action not supported here */ }
}

function clearPositionState() {
    if (!canSetPosition) return;
    try { navigator.mediaSession.setPositionState(); } catch (e) { /* ignore */ }
}

function updatePositionState(force) {
    if (!canSetPosition) return;
    const d = audio.duration;
    if (!isFinite(d) || d <= 0) return;
    const now = Date.now();
    if (!force && now - lastPositionPush < 1000) return;
    lastPositionPush = now;
    const position = Math.min(Math.max(audio.currentTime || 0, 0), d);
    try {
        navigator.mediaSession.setPositionState({
            duration: d,
            playbackRate: audio.playbackRate || 1,
            position,
        });
    } catch (e) { /* some browsers reject tiny rounding mismatches */ }
}

function seekTo(t) {
    const d = audio.duration;
    if (!isFinite(d) || d <= 0) return;
    audio.currentTime = Math.min(Math.max(t, 0), d);
    updatePositionState(true);
}

// بيربط أزرار شاشة القفل والإشعار بالمشغّل اللي في الصفحة، ويقفل أزرار
// «السابق»/«التالي» في أول وآخر المصحف.
function syncMediaActions() {
    if (!hasMediaSession) return;
    const n = state.current;
    const hasPrev = !!(n && n > 1);
    const hasNext = !!(n && n < surahs.length);
    safeAction('play', () => { pausedByUser = false; const p = audio.play(); if (p && p.catch) p.catch(() => {}); });
    safeAction('pause', () => { pausedByUser = true; audio.pause(); });
    safeAction('stop', () => {
        stoppedByUser = true;
        audio.pause();
        try { audio.currentTime = 0; } catch (e) { /* ignore */ }
        navigator.mediaSession.playbackState = 'none';
        clearPositionState();
    });
    safeAction('previoustrack', hasPrev ? () => play(n - 1) : null);
    safeAction('nexttrack', hasNext ? () => play(n + 1) : null);
    safeAction('seekbackward', (d) => seekTo((audio.currentTime || 0) - ((d && d.seekOffset) || 10)));
    safeAction('seekforward', (d) => seekTo((audio.currentTime || 0) + ((d && d.seekOffset) || 10)));
    safeAction('seekto', (d) => { if (d && d.seekTime != null) seekTo(d.seekTime); });
}

syncMediaActions();

['loadedmetadata', 'durationchange', 'seeked', 'ratechange', 'playing'].forEach((ev) => {
    audio.addEventListener(ev, () => updatePositionState(true));
});
audio.addEventListener('timeupdate', () => updatePositionState(false));

/* ---------- keep his place: survive app switches and reloads ---------- */

let resumeOnReturn = null;
let lastPlaceSave = 0;

function savePlace(force) {
    if (state.current == null) return;
    const now = Date.now();
    if (!force && now - lastPlaceSave < 5000) return;
    lastPlaceSave = now;
    try {
        localStorage.setItem(LS.last, JSON.stringify({
            reciter: state.reciter,
            n: state.current,
            time: audio.currentTime || 0,
            playing: !audio.paused,
            at: now,
        }));
    } catch (e) { /* storage blocked */ }
}

function readPlace() {
    try {
        const raw = localStorage.getItem(LS.last);
        if (!raw) return null;
        const v = JSON.parse(raw);
        if (!v || !v.n || v.n < 1 || v.n > surahs.length) return null;
        return v;
    } catch (e) { return null; }
}

// لو الصفحة اتقفلت وهو بيسمع، بيرجّع نفس السورة ونفس الدقيقة.
function restoreLast() {
    const v = readPlace();
    if (!v) return;
    if (!recOf(v.reciter).id) v.reciter = 'minshawi';
    const recent = Date.now() - (v.at || 0) < 30 * 60 * 1000;
    state.reciter = v.reciter;
    localStorage.setItem(LS.reciter, v.reciter);
    renderTabs();
    state.current = v.n;
    updateNow();
    const downloaded = state.downloaded.has(key(v.reciter, v.n));
    if (!downloaded && !navigator.onLine) { renderList(); return; }
    order = downloaded ? [cacheUrl(v.reciter, v.n)] : sources(v.reciter, v.n);
    pos = 0;
    audio.preload = 'metadata';
    audio.src = order[0];
    const seek = () => {
        if (v.time > 0) { try { audio.currentTime = v.time; } catch (e) { /* ignore */ } }
        audio.removeEventListener('loadedmetadata', seek);
    };
    audio.addEventListener('loadedmetadata', seek);
    renderList();
    if (v.playing && recent) {
        const p = audio.play();
        if (p && p.catch) p.catch(() => { /* the browser wants a tap first; the surah is ready */ });
    }
}

// رجوع من تطبيق تاني: يكمّل من نفس المكان بدل ما يستنى ضغطة.
document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        if (!audio.paused && state.current != null) {
            resumeOnReturn = { n: state.current, time: audio.currentTime || 0 };
        }
        savePlace(true);
        return;
    }
    savePlace(true);
    if (pausedByUser || !resumeOnReturn || !audio.paused || state.current !== resumeOnReturn.n) {
        resumeOnReturn = null;
        return;
    }
    const at = resumeOnReturn.time;
    resumeOnReturn = null;
    try {
        if (at > 0 && Math.abs((audio.currentTime || 0) - at) > 1) audio.currentTime = at;
    } catch (e) { /* ignore */ }
    const p = audio.play();
    if (p && p.catch) p.catch(() => { /* needs a tap; position is kept anyway */ });
});

window.addEventListener('pagehide', () => savePlace(true));
audio.addEventListener('playing', () => { pausedByUser = false; savePlace(true); });
audio.addEventListener('pause', () => savePlace(true));

// الصوت بيتحمّل من اللينك بتاعنا، والسيرفر بتاعنا هو اللي بيجيب الأصل.
const AUDIO_BASE = 'https://raspy-mouse-0523.hassan-amr-vx.workers.dev/audio';
const sources = (reciter, n) => [`${AUDIO_BASE}/${reciter}/${pad(n)}.mp3`];
const cacheUrl = (reciter, n) => new URL(`./audio/${reciter}/${pad(n)}.mp3`, location.href).href;
const key = (reciter, n) => reciter + ':' + n;

const clock = (s) => {
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.round(s % 60);
    const two = (x) => String(x).padStart(2, '0');
    return h > 0 ? `${h}:${two(m)}:${two(sec)}` : `${m}:${two(sec)}`;
};
const mb = (bytes) => bytes >= 1e9 ? (bytes / 1e9).toFixed(2) + ' جيجا' : (bytes / 1e6).toFixed(bytes >= 1e8 ? 0 : 1) + ' ميجا';

/* ---------- rendering ---------- */

function renderTabs() {
    const wrap = $('reciter-tabs');
    wrap.innerHTML = '';
    reciters.forEach((r) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', r.id === state.reciter ? 'true' : 'false');
        b.textContent = r.short;
        b.onclick = () => switchReciter(r.id);
        wrap.appendChild(b);
    });
}

function visibleSurahs() {
    const q = state.query.trim().toLowerCase();
    const digits = q.replace(/[^\d\u0660-\u0669]/g, '').replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));
    const norm = (v) => v.replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
        .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627').replace(/\u0649/g, '\u064A').replace(/\u0629/g, '\u0647').toLowerCase();
    return surahs.filter((s) => {
        if (state.place === 'makkia' && s.place !== 'مكية') return false;
        if (state.place === 'madania' && s.place !== 'مدنية') return false;
        if (!q) return true;
        if (digits && String(s.n) === digits.replace(/^0+/, '')) return true;
        if (norm(s.ar).includes(norm(q))) return true;
        if (norm(s.en).includes(norm(q))) return true;
        return false;
    });
}

function rowFor(s) {
    const k = key(state.reciter, s.n);
    const row = document.createElement('div');
    row.className = 'row' + (state.current === s.n ? ' is-current' : '');
    row.dataset.n = s.n;

    let num;
    if (state.selectMode) {
        num = document.createElement('input');
        num.type = 'checkbox';
        num.className = 'pick';
        num.checked = state.selected.has(s.n);
        num.setAttribute('aria-label', `حدد سورة ${s.ar}`);
        num.onchange = () => {
            if (num.checked) state.selected.add(s.n); else state.selected.delete(s.n);
            row.classList.toggle('is-picked', num.checked);
            updateSelBar();
        };
        if (num.checked) row.classList.add('is-picked');
    } else {
        num = document.createElement('span');
        num.className = 'num';
        num.textContent = s.n;
    }

    const main = document.createElement('button');
    main.type = 'button';
    main.className = 'main';
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = (state.current === s.n && state.status === 'playing' ? '▶ ' : '') + s.ar;
    const meta = document.createElement('span');
    meta.className = 'meta';
    meta.textContent = `${s.ayahs} آية · ${s.place} · ${clock(s.dur[state.reciter])} · ${mb(s.size[state.reciter])}`;
    main.append(name, meta);
    main.onclick = () => play(s.n);

    const dl = document.createElement('button');
    dl.type = 'button';
    dl.className = 'dl';
    const busy = state.busy.get(k);
    if (state.downloaded.has(k)) {
        dl.classList.add('is-done');
        dl.textContent = '✓';
        dl.title = 'منزّلة — دوس للحذف';
        dl.setAttribute('aria-label', `سورة ${s.ar} منزّلة، دوس لحذفها`);
        dl.onclick = () => removeOne(s.n);
    } else if (busy) {
        dl.classList.add('is-busy');
        dl.textContent = busy.total ? Math.min(99, Math.round((busy.got / busy.total) * 100)) + '%' : '…';
        dl.setAttribute('aria-label', `بيتنزّل سورة ${s.ar}`);
    } else {
        dl.textContent = '⬇';
        dl.title = 'نزّلها';
        dl.setAttribute('aria-label', `نزّل سورة ${s.ar}`);
        dl.onclick = () => downloadOne(state.reciter, s.n).catch(() => {});
    }

    row.append(num, main, dl);
    return row;
}

function renderList() {
    const shown = visibleSurahs();
    listEl.innerHTML = '';
    if (!shown.length) {
        const p = document.createElement('p');
        p.className = 'empty';
        p.textContent = 'مفيش سورة بالاسم أو الرقم ده. جرّب اسم تاني أو رقم من 1 لـ 114.';
        listEl.appendChild(p);
    } else {
        const frag = document.createDocumentFragment();
        shown.forEach((s) => frag.appendChild(rowFor(s)));
        listEl.appendChild(frag);
    }
    updateSelBar(shown);
    countEl.textContent = shown.length === surahs.length
        ? `${surahs.length} سورة · ${recOf(state.reciter).short}`
        : `${shown.length} من ${surahs.length} · ${recOf(state.reciter).short}`;
}

function renderRow(n) {
    const old = listEl.querySelector(`.row[data-n="${n}"]`);
    if (!old) return;
    const s = surahOf(n);
    const fresh = rowFor(s);
    old.replaceWith(fresh);
}

function updateNow() {
    const n = state.current;
    if (n == null) {
        $('now-name').textContent = 'اختار سورة من اللستة';
        $('now-meta').textContent = '';
        return;
    }
    const s = surahOf(n);
    $('now-name').textContent = `سورة ${s.ar}`;
    $('now-meta').textContent = `${recOf(state.reciter).short} · ${s.ayahs} آية · ${s.place} · ${clock(s.dur[state.reciter])}`;
    if ('mediaSession' in navigator && window.MediaMetadata) {
        navigator.mediaSession.metadata = new MediaMetadata({
            title: `سورة ${s.ar}`,
            artist: recOf(state.reciter).name,
            album: 'القرآن الكريم · مجوَّد',
            artwork: [
                { src: './icons/icon-192.png', sizes: '192x192', type: 'image/png' },
                { src: './icons/icon-512.png', sizes: '512x512', type: 'image/png' },
            ],
        });
    }
    syncMediaActions();
}

/* ---------- playback ---------- */

let order = [], pos = 0, failTimer = null, tick = null, loadStart = 0;

const clearTimer = () => { if (failTimer) { clearTimeout(failTimer); failTimer = null; } };
const stopTick = () => { if (tick) { clearInterval(tick); tick = null; } };

function setStatus(kind, text) {
    const el = $('status');
    el.className = 'status' + (kind ? ' is-' + kind : '');
    el.textContent = text || '';
}

function armTimer() {
    clearTimer();
    failTimer = setTimeout(nextSource, SOURCE_TIMEOUT);
}

function loadCurrent() {
    const n = state.current;
    if (n == null) return;
    setStatus('loading', 'بيحمّل الصوت… 0 ثانية');
    loadStart = Date.now();
    stopTick();
    tick = setInterval(() => {
        if (state.status !== 'loading') return;
        setStatus('loading', `بيحمّل الصوت… ${Math.round((Date.now() - loadStart) / 1000)} ثانية${pos > 0 ? ` · المصدر ${pos + 1}` : ''}`);
    }, 1000);
    state.status = 'loading';
    audio.src = order[pos];
    audio.load();
    const p = audio.play();
    if (p && p.catch) p.catch(() => {});
    armTimer();
    updateNow();
}

function nextSource() {
    clearTimer();
    if (pos + 1 < order.length) {
        pos += 1;
        loadCurrent();
        return;
    }
    stopTick();
    state.status = 'error';
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'none';
    clearPositionState();
    const off = !navigator.onLine;
    setStatus('error', off
        ? 'السورة دي مش منزّلة، ومفيش نت دلوقتي. نزّلها الأول وانت متصل.'
        : 'مش قادر يشغّل الصوت. اتأكد من النت وجرّب تاني، أو نزّل السورة الأول وشغّلها من التنزيل.');
    renderList();
}

function play(n) {
    const k = key(state.reciter, n);
    state.current = n;
    const downloaded = state.downloaded.has(k);
    order = downloaded ? [cacheUrl(state.reciter, n)] : sources(state.reciter, n);
    pos = 0;
    if (downloaded) setStatus('', 'بتشتغل من التنزيل على الموبايل');
    loadCurrent();
    renderList();
    const row = listEl.querySelector(`.row[data-n="${n}"]`);
    if (row) row.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function switchReciter(id) {
    if (id === state.reciter) return;
    state.reciter = id;
    localStorage.setItem(LS.reciter, id);
    renderTabs();
    renderList();
    updateStorage();
    if (state.current != null) play(state.current);
    else updateNow();
}

audio.addEventListener('playing', () => {
    clearTimer(); stopTick();
    state.status = 'playing';
    setStatus('', state.downloaded.has(key(state.reciter, state.current)) ? 'بتشتغل من التنزيل على الموبايل' : '');
    renderList();
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing';
});
audio.addEventListener('waiting', () => {
    if (state.status === 'error') return;
    state.status = 'loading';
    setStatus('loading', 'بيحمّل الصوت…');
    armTimer();
});
audio.addEventListener('stalled', () => {
    if (state.status === 'error') return;
    armTimer();
});
audio.addEventListener('pause', () => {
    clearTimer(); stopTick();
    if (state.status === 'playing') { state.status = 'idle'; renderList(); }
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = stoppedByUser ? 'none' : 'paused';
    stoppedByUser = false;
});
audio.addEventListener('error', () => nextSource());
audio.addEventListener('ended', () => {
    const stop = () => {
        if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'none';
        clearPositionState();
    };
    if (!state.continuous || state.current == null) { state.status = 'idle'; stop(); return; }
    if (state.current < surahs.length) play(state.current + 1);
    else { state.status = 'idle'; setStatus('', 'خلصت المصحف كله.'); stop(); }
});

$('prev').onclick = () => { if (state.current && state.current > 1) play(state.current - 1); };
$('next').onclick = () => { if (state.current && state.current < surahs.length) play(state.current + 1); };
$('continuous').onclick = () => {
    state.continuous = !state.continuous;
    localStorage.setItem(LS.continuous, state.continuous ? '1' : '0');
    $('continuous').setAttribute('aria-pressed', String(state.continuous));
    $('continuous').textContent = 'متواصل: ' + (state.continuous ? 'شغال' : 'متوقف');
};

// أزرار شاشة القفل بتتظبط في syncMediaActions() وبتتحدّث مع كل سورة.

/* ---------- downloads ---------- */

async function fetchAudio(reciter, n) {
    for (const url of sources(reciter, n)) {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 25000);
        try {
            const res = await fetch(url, { signal: ctrl.signal, mode: 'cors' });
            clearTimeout(t);
            if (res.ok && res.body) return res;
        } catch (e) {
            clearTimeout(t);
        }
    }
    throw new Error('sources-failed');
}

async function downloadOne(reciter, n) {
    const k = key(reciter, n);
    if (state.busy.has(k) || state.downloaded.has(k)) return;
    const cache = await caches.open(AUDIO_CACHE);
    const url = cacheUrl(reciter, n);
    if (await cache.match(url)) { markDone(k); return; }

    state.busy.set(k, { got: 0, total: surahOf(n).size[reciter] });
    renderRow(n);
    try {
        if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
        const res = await fetchAudio(reciter, n);
        const total = Number(res.headers.get('content-length')) || 0;
        let got = 0, lastPaint = 0;
        const stream = res.body.pipeThrough(new TransformStream({
            transform(chunk, ctrl) {
                got += chunk.byteLength;
                const b = state.busy.get(k);
                if (b) { b.got = got; if (total) b.total = total; }
                if (performance.now() - lastPaint > 350) { lastPaint = performance.now(); renderRow(n); }
                ctrl.enqueue(chunk);
            },
        }));
        const headers = new Headers({ 'content-type': 'audio/mpeg' });
        if (total) headers.set('content-length', String(total));
        await cache.put(url, new Response(stream, { status: 200, headers }));
        state.busy.delete(k);
        markDone(k);
    } catch (e) {
        state.busy.delete(k);
        renderRow(n);
        updateStorage();
        const q = $('queue-line');
        q.hidden = false;
        q.textContent = e && e.name === 'QuotaExceededError'
            ? 'المساحة على الموبايل مش كافية للسورة دي. احذف سور مش محتاجها.'
            : 'التنزيل ما كملش. اتأكد من النت وجرّب تاني.';
        throw e;
    }
}

function markDone(k) {
    state.downloaded.add(k);
    const n = Number(k.split(':')[1]);
    renderRow(n);
    updateStorage();
}

async function removeOne(n) {
    const k = key(state.reciter, n);
    if (!state.downloaded.has(k)) return;
    if (!window.confirm(`تحذف تنزيل سورة ${surahOf(n).ar}؟`)) return;
    const cache = await caches.open(AUDIO_CACHE);
    await cache.delete(cacheUrl(state.reciter, n));
    state.downloaded.delete(k);
    renderRow(n);
    updateStorage();
}

async function refreshDownloads() {
    if (!('caches' in window)) return;
    try {
        const cache = await caches.open(AUDIO_CACHE);
        const reqs = await cache.keys();
        state.downloaded = new Set();
        reqs.forEach((req) => {
            const m = /\/audio\/([a-z]+)\/(\d{3})\.mp3$/.exec(req.url);
            if (m) state.downloaded.add(m[1] + ':' + Number(m[2]));
        });
    } catch (e) { /* ignore */ }
}

async function updateStorage() {
    const rec = state.reciter;
    let bytes = 0, count = 0;
    state.downloaded.forEach((k) => {
        if (!k.startsWith(rec + ':')) return;
        count += 1;
        bytes += surahOf(Number(k.split(':')[1])).size[rec];
    });
    let line = count
        ? `${count} سورة منزّلة (${mb(bytes)}) من ${recOf(rec).short}`
        : `مفيش سور منزّلة من ${recOf(rec).short}`;
    let ratio = 0;
    if (navigator.storage && navigator.storage.estimate) {
        try {
            const est = await navigator.storage.estimate();
            if (est && est.quota) {
                ratio = Math.min(1, (est.usage || 0) / est.quota);
                line += ` · فاضي على الموبايل ${mb(Math.max(0, est.quota - (est.usage || 0)))}`;
            }
        } catch (e) { /* ignore */ }
    }
    $('storage-line').textContent = line;
    $('storage-bar').style.width = Math.round(ratio * 100) + '%';
}

function queuePaint(done, total, label, currentName) {
    $('queue-line').textContent = `${label} · ${done} من ${total}${currentName ? ' · سورة ' + currentName : ''}`;
    $('queue-bar').style.width = (total ? Math.round((done / total) * 100) : 0) + '%';
}

async function runQueue(numbers, label) {
    if (state.queue) return;
    state.queue = { cancel: false };
    $('queue-box').hidden = false;
    $('queue-cancel').hidden = false;
    const total = numbers.length;
    let done = 0;
    queuePaint(0, total, label, '');
    for (const n of numbers) {
        if (state.queue.cancel) break;
        queuePaint(done, total, label, surahOf(n).ar);
        try { await downloadOne(state.reciter, n); } catch (e) { /* keep going */ }
        done += 1;
        queuePaint(done, total, label, '');
    }
    const cancelled = state.queue && state.queue.cancel;
    $('queue-line').textContent = cancelled ? `وقفت. نزّلت ${done} من ${total}.` : `${label} خلص: ${done} سورة.`;
    $('queue-cancel').hidden = true;
    state.queue = null;
    setTimeout(() => { if (!state.queue) $('queue-box').hidden = true; }, 8000);
}

$('dl-juz30').onclick = () => downloadJuz(30);

$('dl-all').onclick = () => {
    const rec = state.reciter;
    const list = surahs.filter((s) => !state.downloaded.has(key(rec, s.n))).map((s) => s.n);
    if (!list.length) { $('queue-box').hidden = false; $('queue-line').textContent = 'المصحف منزّل كله خلاص.'; return; }
    const size = list.reduce((a, n) => a + surahOf(n).size[rec], 0);
    if (!window.confirm(`تنزيل المصحف كله بصوت ${recOf(rec).short}: ${list.length} سورة، ${mb(size)}. ده كبير وقد ياخد وقت طويل على النت العادي. تحب تكمل؟`)) return;
    runQueue(list, 'المصحف كامل');
};

$('dl-clear').onclick = async () => {
    const rec = state.reciter;
    const mine = [...state.downloaded].filter((k) => k.startsWith(rec + ':'));
    if (!mine.length) { $('queue-box').hidden = false; $('queue-line').textContent = 'مفيش تنزيلات تتحذف.'; return; }
    if (!window.confirm(`تحذف ${mine.length} سورة منزّلة بصوت ${recOf(rec).short}؟`)) return;
    const cache = await caches.open(AUDIO_CACHE);
    for (const k of mine) {
        await cache.delete(cacheUrl(rec, Number(k.split(':')[1])));
        state.downloaded.delete(k);
    }
    renderList();
    updateStorage();
};

/* ---------- search / filters ---------- */

$('q').addEventListener('input', (e) => { state.query = e.target.value; renderList(); });
[['all', 'الكل'], ['makkia', 'مكية'], ['madania', 'مدنية']].forEach(([value, label]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.setAttribute('aria-pressed', value === state.place ? 'true' : 'false');
    b.onclick = () => {
        state.place = value;
        [...$('places').children].forEach((c) => c.setAttribute('aria-pressed', String(c === b)));
        renderList();
    };
    $('places').appendChild(b);
});

/* ---------- selection ---------- */

function updateSelBar(shown) {
    const list = shown || visibleSurahs();
    $('selbar').hidden = !state.selectMode;
    $('sel-toggle').setAttribute('aria-pressed', String(state.selectMode));
    $('sel-toggle').textContent = 'تحديد';
    if (!state.selectMode) return;
    const picked = [...state.selected];
    const size = picked.reduce((a, n) => a + surahOf(n).size[state.reciter], 0);
    $('selinfo').textContent = picked.length
        ? `${picked.length} سورة محددة · ${mb(size)}`
        : 'علم على السور اللي عايز تنزّلها';
    $('sel-dl').disabled = !picked.length;
    const allInView = list.length > 0 && list.every((s) => state.selected.has(s.n));
    $('sel-all').textContent = allInView ? 'إلغاء تحديد الكل' : `تحديد الكل (${list.length})`;
}

function toggleSelectMode() {
    state.selectMode = !state.selectMode;
    if (!state.selectMode) state.selected.clear();
    renderList();
}

$('sel-toggle').onclick = toggleSelectMode;
$('sel-exit').onclick = () => { state.selectMode = false; state.selected.clear(); renderList(); };
$('sel-all').onclick = () => {
    const list = visibleSurahs();
    const all = list.every((s) => state.selected.has(s.n));
    list.forEach((s) => { if (all) state.selected.delete(s.n); else state.selected.add(s.n); });
    renderList();
};
$('sel-dl').onclick = () => {
    const rec = state.reciter;
    const list = [...state.selected].filter((n) => !state.downloaded.has(key(rec, n))).sort((a, b) => a - b);
    if (!list.length) {
        $('queue-box').hidden = false;
        $('queue-line').textContent = 'السور المحددة منزّلة خلاص.';
        setTimeout(() => { if (!state.queue) $('queue-box').hidden = true; }, 5000);
        return;
    }
    const size = list.reduce((a, n) => a + surahOf(n).size[rec], 0);
    if (!window.confirm(`تنزيل ${list.length} سورة (${mb(size)}) بصوت ${recOf(rec).short}؟`)) return;
    state.selectMode = false;
    state.selected.clear();
    renderList();
    runQueue(list, `${list.length} سورة محددة`);
};

/* ---------- juz picker ---------- */

(function fillJuz() {
    const sel = $('juz-select');
    for (let j = 1; j <= 30; j += 1) {
        const nums = juzSurahs(j);
        const o = document.createElement('option');
        o.value = String(j);
        o.textContent = `الجزء ${j} · سور ${nums[0]}–${nums[nums.length - 1]}`;
        sel.appendChild(o);
    }
    sel.value = '30';
})();

function downloadJuz(j) {
    const rec = state.reciter;
    const list = juzSurahs(j).filter((n) => !state.downloaded.has(key(rec, n)));
    if (!list.length) {
        $('queue-box').hidden = false;
        $('queue-line').textContent = `الجزء ${j} منزّل خلاص.`;
        setTimeout(() => { if (!state.queue) $('queue-box').hidden = true; }, 5000);
        return;
    }
    const size = list.reduce((a, n) => a + surahOf(n).size[rec], 0);
    if (!window.confirm(`تنزيل الجزء ${j}: ${list.length} سورة، ${mb(size)}، بصوت ${recOf(rec).short}؟`)) return;
    runQueue(list, `الجزء ${j}`);
}

$('dl-juz').onclick = () => downloadJuz(Number($('juz-select').value));
$('queue-cancel').onclick = () => { if (state.queue) state.queue.cancel = true; };

/* ---------- install / offline ---------- */

let deferred = null;
window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e;
    $('install-btn').hidden = false;
});
$('install-btn').onclick = async () => {
    if (deferred) {
        deferred.prompt();
        try { await deferred.userChoice; } catch (e) { /* ignore */ }
        deferred = null;
        $('install-btn').hidden = true;
    } else {
        const d = $('install-help');
        d.open = true;
        d.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
};
window.addEventListener('appinstalled', () => { $('install-btn').hidden = true; });

const banner = $('offline-banner');
const syncOnline = () => { banner.hidden = navigator.onLine; };
window.addEventListener('online', syncOnline);
window.addEventListener('offline', syncOnline);
syncOnline();

if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
    });
}

/* ---------- boot ---------- */

$('continuous').setAttribute('aria-pressed', String(state.continuous));
$('continuous').textContent = 'متواصل: ' + (state.continuous ? 'شغال' : 'متوقف');
renderTabs();
renderList();
updateNow();
refreshDownloads().then(() => { restoreLast(); renderList(); updateStorage(); });
updateStorage();
})();
