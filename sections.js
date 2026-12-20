/* الأقسام: الرئيسية · الأذكار · السبحة · مواعيد الصلاة.
   مشغّل القرآن في app.js ومالوش دعوة بالملف ده — بنقرا منه بس (اسم السورة وحالة التشغيل). */
(function () {
    'use strict';

    var $ = function (id) { return document.getElementById(id); };
    var PT = window.PrayerTimes;
    // كل الأرقام في الصفحة لاتينية (زي التطبيق)، والعربي والاتجاه زي ما هما.
    var NUM = new Intl.NumberFormat('ar-EG-u-nu-latn', { numberingSystem: 'latn' });
    var ar = function (n) {
        if (typeof n === 'number') return NUM.format(n);
        return String(n).replace(/[\u0660-\u0669\u06F0-\u06F9]/g, function (d) {
            var c = d.charCodeAt(0);
            return String(c >= 0x06F0 ? c - 0x06F0 : c - 0x0660);
        });
    };
    var pad2 = function (n) { return (n < 10 ? '0' : '') + n; };

    function store(key, value) {
        try {
            if (value === undefined) {
                var raw = localStorage.getItem(key);
                return raw == null ? null : JSON.parse(raw);
            }
            localStorage.setItem(key, JSON.stringify(value));
        } catch (e) { /* التخزين مقفول */ }
        return null;
    }

    /* ---------- إعدادات الأذان والتطبيق: جسر مع أندرويد لو موجود ---------- */

    var ADHAN_VOICES = [
        { id: 'tubar', name: 'نصر الدين طوبار' },
        { id: 'madinah', name: 'أذان المدينة المنورة' },
        { id: 'makkah', name: 'أذان مكة المكرمة' },
        { id: 'abdulbasit', name: 'عبد الباسط عبد الصمد' },
        { id: 'refaat', name: 'محمد رفعت (تسجيل قديم)' },
        { id: 'qatami', name: 'ناصر القطامي' },
    ];

    function knownVoice(id) {
        return ADHAN_VOICES.some(function (v) { return v.id === id; });
    }

    // بنقرا الجسر من window كل مرة، مش بنمسكه مرة واحدة، عشان لو اتأخر في الحقن
    // أو التطبيق رماه من جديد الصفحة تلاقيه.
    function bridge() { return window.QuranNative || null; }

    function nativeSettings() {
        var N = bridge();
        if (!N || typeof N.getSettings !== 'function') return null;
        try {
            var v = N.getSettings();
            return v ? JSON.parse(v) : null;
        } catch (e) { return null; }
    }

    function saveNativeSettings(obj) {
        var N = bridge();
        if (!N || typeof N.setSettings !== 'function') return false;
        try { N.setSettings(JSON.stringify(obj)); return true; } catch (e) { return false; }
    }

    // الطريقة اللي التطبيق بيحسب بيها الأذان لازم تكون هي نفسها اللي فوق الشاشة،
    // وإلا الوقت المعروض مش هو الوقت اللي الأذان هيضرب فيه.
    var METHOD_TO_APP = { egypt: 'egyptian', mwl: 'mwl', makkah: 'umm_al_qura' };
    var METHOD_FROM_APP = { egyptian: 'egypt', mwl: 'mwl', umm_al_qura: 'makkah' };
    var appMethod = null;

    function syncMethodFromApp() {
        var s = nativeSettings();
        if (!s || typeof s.method !== 'string') return false;
        appMethod = s.method;
        var page = METHOD_FROM_APP[s.method];
        if (page) store('app.method', page);
        return true;
    }

    var adhan = (function () {
        var fromApp = nativeSettings();
        var saved = store('app.adhan') || {};
        var appVoice = (fromApp && typeof fromApp.adhan === 'string' && fromApp.adhan) ? fromApp.adhan : null;
        // صوت التطبيق بنحتفظ بيه زي ما هو حتى لو الصفحة ماتعرفهوش: مانستبدلوش
        // بطوبار، عشان اختياره في التطبيق مايتغيّرش من غير ما هو يطلبه.
        return {
            on: (fromApp && typeof fromApp.adhanOn === 'boolean') ? fromApp.adhanOn
                : (typeof saved.on === 'boolean' ? saved.on : true),
            voice: appVoice || saved.voice || 'tubar',
            appVoice: appVoice,
        };
    })();

    syncMethodFromApp();

    /* ---------- الوضع الليلي ---------- */

    var THEME_KEY = 'qrn.theme';
    var THEME_META = { dark: '#07100f', light: '#0d3b3a' };
    var mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

    function systemTheme() { return (mq && mq.matches) ? 'dark' : 'light'; }
    function savedTheme() {
        var v = store(THEME_KEY);
        return (v === 'dark' || v === 'light') ? v : null;
    }
    function appTheme() {
        var s = nativeSettings();
        return (s && (s.theme === 'dark' || s.theme === 'light')) ? s.theme : null;
    }
    function forgetTheme() {
        try { localStorage.removeItem(THEME_KEY); } catch (e) { /* التخزين مقفول */ }
    }

    function applyTheme(mode, persist) {
        var m = (mode === 'dark' || mode === 'light') ? mode : systemTheme();
        document.documentElement.setAttribute('data-theme', m);
        if (persist) store(THEME_KEY, m);
        var meta = document.querySelector('meta[name="theme-color"]');
        if (meta) meta.setAttribute('content', THEME_META[m]);
        var b = $('theme-btn');
        if (b) {
            b.setAttribute('aria-pressed', String(m === 'dark'));
            var label = m === 'dark' ? 'الوضع النهاري' : 'الوضع الليلي';
            b.setAttribute('aria-label', label);
            b.setAttribute('title', label);
            var sun = b.querySelector('.ico-sun');
            var moon = b.querySelector('.ico-moon');
            if (sun) sun.style.display = m === 'dark' ? '' : 'none';
            if (moon) moon.style.display = m === 'dark' ? 'none' : '';
        }
        return m;
    }

    function currentTheme() {
        return document.documentElement.getAttribute('data-theme') || systemTheme();
    }

    // الترتيب: التطبيق لو قال وضع، وبعده اختيار المستخدم على الجهاز، وبعده النظام.
    // التطبيق هو اللي بيشغّل شاشته هو كمان، فبنمشي على كلامه ونحفظه عندنا عشان
    // الاتنين ما يختلفوش.
    function resolveTheme() {
        var a = appTheme();
        if (a) { store(THEME_KEY, a); return a; }
        var s = savedTheme();
        return s || systemTheme();
    }

    // التطبيق يقدر يحدد الوضع من بره: QuranTheme.set('dark' | 'light' | 'system')
    window.QuranTheme = {
        set: function (mode) {
            if (mode === 'system') { forgetTheme(); return applyTheme(systemTheme()); }
            return applyTheme(mode, true);
        },
        get: currentTheme,
    };

    // التطبيق بينادي الدالة دي لما الوضع يتغيّر (مثلاً وهو راجع من الإعدادات).
    // نفس اللي بيحصل من QuranTheme.set بالظبط.
    window.QuranThemeChanged = function (mode) {
        if (mode === 'system') { forgetTheme(); return applyTheme(systemTheme()); }
        return applyTheme(mode, true);
    };

    function toggleTheme() {
        var next = currentTheme() === 'dark' ? 'light' : 'dark';
        applyTheme(next, true);
        // بنقول للتطبيق على الاختيار، عشان شاشته تمشي على نفس الوضع.
        saveNativeSettings({ theme: next });
        return next;
    }

    function syncThemeFromApp() {
        var a = appTheme();
        if (!a) return false;
        store(THEME_KEY, a);
        applyTheme(a);
        return true;
    }

    if ($('theme-btn')) $('theme-btn').onclick = toggleTheme;
    if (mq && mq.addEventListener) {
        mq.addEventListener('change', function () {
            if (!savedTheme() && !appTheme()) applyTheme(systemTheme());
        });
    }
    applyTheme(resolveTheme());

    function saveAdhan() {
        store('app.adhan', { on: adhan.on, voice: adhan.voice });
        var patch = { adhanOn: adhan.on };
        // لو الصوت مش من الأصوات اللي الصفحة تعرفها، مانبعتش adhan خالص:
        // التطبيق يسيب صوته زي ما هو، بدل ما نكتبله طوبار بالغلط.
        if (knownVoice(adhan.voice)) patch.adhan = adhan.voice;
        saveNativeSettings(patch);
    }

    /* ---------- التنقل ---------- */

    var VIEWS = {
        home: { title: 'القرآن والأذكار', sub: 'مصحف · أذكار · سبحة · مواعيد الصلاة' },
        quran: { title: 'القرآن الكريم', sub: 'المنشاوي وعبد الباسط · مجوَّد' },
        adhkar: { title: 'الأذكار', sub: 'صباح ومساء وبعد الصلاة والنوم' },
        tasbih: { title: 'السبحة', sub: 'عدّاد التسبيح' },
        prayer: { title: 'مواعيد الصلاة', sub: 'الهيئة المصرية العامة للمساحة' },
    };
    var current = 'home';

    function go(view, push) {
        if (!VIEWS[view]) view = 'home';
        current = view;
        document.body.setAttribute('data-view', view);
        Object.keys(VIEWS).forEach(function (v) {
            var el = $('view-' + v);
            if (el) el.hidden = v !== view;
        });
        $('page-title').textContent = VIEWS[view].title;
        $('page-sub').textContent = VIEWS[view].sub;
        $('back-btn').hidden = view === 'home';
        if (push !== false) {
            var h = '#' + view;
            if (location.hash !== h) {
                try { history.pushState({ v: view }, '', h); } catch (e) { location.hash = h; }
            }
        }
        window.scrollTo(0, 0);
        if (view === 'home') paintHome();
        if (view === 'adhkar') paintAdhkar();
        if (view === 'tasbih') paintTasbih();
        if (view === 'prayer') paintPrayer();
    }

    function viewFromHash() {
        var h = (location.hash || '').replace(/^#\/?/, '');
        return VIEWS[h] ? h : 'home';
    }

    document.addEventListener('click', function (e) {
        var t = e.target.closest ? e.target.closest('[data-go]') : null;
        if (t) { go(t.getAttribute('data-go')); }
    });
    $('back-btn').onclick = function () { go('home'); };
    window.addEventListener('popstate', function () { go(viewFromHash(), false); });

    /* ---------- الرئيسية ---------- */

    function hijriToday() {
        try {
            return new Intl.DateTimeFormat('ar-EG-u-ca-islamic-umalqura-nu-latn', {
                day: 'numeric', month: 'long', year: 'numeric', numberingSystem: 'latn',
            }).format(new Date());
        } catch (e) { return ''; }
    }

    function gregorianToday() {
        try {
            return new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
                weekday: 'long', day: 'numeric', month: 'long', numberingSystem: 'latn',
            }).format(new Date());
        } catch (e) { return ''; }
    }

    function paintHome() {
        var h = hijriToday();
        var g = gregorianToday();
        $('home-date').textContent = g + (h ? ' · ' + h : '');

        var info = nextPrayerInfo();
        var chip = $('home-next');
        if (info) {
            chip.hidden = false;
            $('home-next-name').textContent = PT.NAMES[info.key];
            $('home-next-count').textContent = PT.fmtTime(info.at, place().tz) + ' · باقي ' + humanLeft(info.at);
        } else {
            chip.hidden = true;
        }
        paintPlayingStrip();
    }

    function paintPlayingStrip() {
        var strip = $('home-playing');
        var name = ($('now-name') || {}).textContent || '';
        var audio = $('audio');
        if (!name || name.indexOf('سورة ') !== 0) { strip.hidden = true; return; }
        strip.hidden = false;
        var paused = audio ? audio.paused : true;
        $('home-playing-text').textContent = (paused ? 'واقفة عند ' : 'بتسمع ') + name;
    }

    $('home-playing').onclick = function () { go('quran'); };
    $('home-next').onclick = function () { go('prayer'); };

    /* ---------- الأذكار ---------- */

    var ADH = window.ADHKAR || { source: {}, groups: [] };
    var adhState = { group: 'day', mode: null };

    function todayKey() {
        var d = new Date();
        return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
    }

    function adhProgress() {
        var p = store('app.adhkar');
        if (!p || p.date !== todayKey()) return { date: todayKey(), g: {} };
        return p;
    }

    function saveAdhProgress(p) { store('app.adhkar', p); pushAdhkarToNative(p); }

    // العداد واحد في مكانين: الصفحة والويدجت. الصفحة تبعت للويلجت كل ما يتغيّر،
    // وتاخد منه أول ما تفتح، من غير ما ينزل عدّاد ورا.
    function adhBridge() {
        return (window.Android && typeof window.Android.adhkarProgress === 'function') ? window.Android : null;
    }

    function pushAdhkarToNative(p) {
        var b = adhBridge();
        if (!b) return;
        try {
            var counts = {};
            var g = (p && p.g) || {};
            Object.keys(g).forEach(function (k) {
                Object.keys(g[k] || {}).forEach(function (h) { counts[h] = g[k][h]; });
            });
            b.adhkarProgress(JSON.stringify({ date: (p && p.date) || todayKey(), c: counts }));
        } catch (e) { /* الجسر مش جاهز */ }
    }

    var adhPulled = false;

    function pullAdhkarFromNative() {
        if (adhPulled) return;
        adhPulled = true;
        var b = adhBridge();
        if (!b || typeof b.adhkarCounts !== 'function') return;
        try {
            var raw = b.adhkarCounts();
            if (!raw) return;
            var from = JSON.parse(raw);
            if (!from || from.date !== todayKey() || !from.c) return;
            var p = adhProgress();
            Object.keys(from.c).forEach(function (h) {
                var n = from.c[h] || 0;
                ADH.groups.forEach(function (g) {
                    var hit = g.items.some(function (it) { return it.h === h; });
                    if (!hit) return;
                    var bucket = p.g[g.id] || (p.g[g.id] = {});
                    if (n > (bucket[h] || 0)) bucket[h] = n;
                });
            });
            store('app.adhkar', p);
        } catch (e) { /* ignore */ }
    }

    function defaultMode() {
        var h = new Date().getHours();
        return h >= 15 ? 'e' : 'm';
    }

    function itemsFor(group, mode) {
        return group.items.filter(function (it) {
            if (!it.w) return true;
            return it.w === mode;
        });
    }

    function paintAdhkar() {
        var groupsEl = $('adhkar-groups');
        if (!groupsEl.children.length) {
            ADH.groups.forEach(function (g) {
                var b = document.createElement('button');
                b.type = 'button';
                b.className = 'seg';
                b.textContent = g.title;
                b.setAttribute('data-g', g.id);
                b.setAttribute('aria-pressed', 'false');
                groupsEl.appendChild(b);
            });
            groupsEl.addEventListener('click', function (e) {
                var b = e.target.closest('button[data-g]');
                if (!b) return;
                adhState.group = b.getAttribute('data-g');
                paintAdhkar();
            });
        }
        if (!adhState.mode) adhState.mode = defaultMode();

        Array.prototype.forEach.call(groupsEl.children, function (b) {
            b.setAttribute('aria-pressed', String(b.getAttribute('data-g') === adhState.group));
        });

        var group = ADH.groups.filter(function (g) { return g.id === adhState.group; })[0] || ADH.groups[0];

        var modeEl = $('adhkar-mode');
        if (group.id === 'day') {
            modeEl.hidden = false;
            if (!modeEl.children.length) {
                [['m', 'صباح'], ['e', 'مساء']].forEach(function (p) {
                    var b = document.createElement('button');
                    b.type = 'button';
                    b.className = 'seg';
                    b.textContent = p[1];
                    b.setAttribute('data-m', p[0]);
                    modeEl.appendChild(b);
                });
                modeEl.addEventListener('click', function (e) {
                    var b = e.target.closest('button[data-m]');
                    if (!b) return;
                    adhState.mode = b.getAttribute('data-m');
                    paintAdhkar();
                });
            }
            Array.prototype.forEach.call(modeEl.children, function (b) {
                b.setAttribute('aria-pressed', String(b.getAttribute('data-m') === adhState.mode));
            });
        } else {
            modeEl.hidden = true;
        }

        $('adhkar-title').textContent = group.title;
        $('adhkar-note').textContent = group.id === 'day'
            ? 'باب واحد فيه الصبح والمساء. بعض الأذكار ليها لفظ مختلف في المساء (زي «أمسينا» بدل «أصبحنا»)؛ واللي بيتقال في المساء بس أو في الصباح بس معلَّم عليه.'
            : group.sub;

        var items = itemsFor(group, adhState.mode);
        pullAdhkarFromNative();
        var prog = adhProgress();
        var counts = prog.g[group.id] || (prog.g[group.id] = {});
        var listEl = $('adhkar-list');
        listEl.innerHTML = '';

        items.forEach(function (it, i) {
            var done = (counts[it.h] || 0) >= it.c;
            var card = document.createElement('article');
            card.className = 'dhikr' + (done ? ' is-done' : '');
            card.setAttribute('data-h', it.h);
            card.setAttribute('role', 'button');
            card.tabIndex = 0;

            if (it.img) {
                // الآيات من صورة المصحف نفسها، ما تتكتبش تاني
                var plate = document.createElement('img');
                plate.className = 'dhikr-plate';
                plate.src = it.img;
                plate.alt = it.t;
                plate.loading = 'lazy';
                plate.draggable = false;
                card.appendChild(plate);
            } else {
                var txt = document.createElement('p');
                txt.className = 'dhikr-text';
                txt.textContent = it.t;
                card.appendChild(txt);
            }

            var foot = document.createElement('div');
            foot.className = 'dhikr-foot';

            // العدّاد (×العدد و المنجَز) أول عنصر، فيقعد على ناحية اليمين في كل كارت،
            // والمرجع والوسم بعدهم على الشمال.
            var cnt = document.createElement('span');
            cnt.className = 'dhikr-count';
            cnt.textContent = '×' + ar(it.c);
            foot.appendChild(cnt);

            var tap = document.createElement('span');
            tap.className = 'dhikr-tap';
            tap.textContent = done ? '✓ خلص' : ar(counts[it.h] || 0) + '/' + ar(it.c);
            foot.appendChild(tap);

            if (it.w) {
                var tag = document.createElement('span');
                tag.className = 'dhikr-tag';
                tag.textContent = it.w === 'm' ? 'الصبح' : 'المساء';
                foot.appendChild(tag);
            }

            if (it.r) {
                var ref = document.createElement('span');
                ref.className = 'dhikr-ref';
                ref.textContent = it.r;
                foot.appendChild(ref);
            }

            card.appendChild(foot);
            listEl.appendChild(card);
        });

        paintAdhProgress(items, counts);
    }

    $('adhkar-list').addEventListener('click', function (e) {
        var card = e.target.closest('.dhikr');
        if (!card) return;
        bumpDhikr(card);
    });
    $('adhkar-list').addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        var card = e.target.closest('.dhikr');
        if (!card) return;
        e.preventDefault();
        bumpDhikr(card);
    });

    function paintAdhProgress(items, counts) {
        var doneCount = items.filter(function (it) { return (counts[it.h] || 0) >= it.c; }).length;
        $('adhkar-progress').hidden = false;
        $('adhkar-bar').style.width = (items.length ? Math.round((doneCount / items.length) * 100) : 0) + '%';
        $('adhkar-progress-line').textContent = doneCount === items.length
            ? 'خلصت ' + ar(items.length) + ' ذكر. تقبّل الله.'
            : 'خلصت ' + ar(doneCount) + ' من ' + ar(items.length);
    }

    function bumpDhikr(card) {
        var group = ADH.groups.filter(function (g) { return g.id === adhState.group; })[0];
        var items = itemsFor(group, adhState.mode);
        var h = card.getAttribute('data-h');
        var it = items.filter(function (x) { return x.h === h; })[0];
        if (!it) return;
        var prog = adhProgress();
        var counts = prog.g[group.id] || (prog.g[group.id] = {});
        var now = (counts[h] || 0);
        if (now >= it.c) {
            counts[h] = 0;
        } else {
            counts[h] = now + 1;
            if (navigator.vibrate) { try { navigator.vibrate(12); } catch (e) { /* ignore */ } }
        }
        saveAdhProgress(prog);

        // بنحدّث البطاقة نفسها بس، عشان مايتحركش مكان القارئ وسط الذكر.
        var nowCount = counts[h] || 0;
        var isDone = nowCount >= it.c;
        card.classList.toggle('is-done', isDone);
        var tapEl = card.querySelector('.dhikr-tap');
        if (tapEl) tapEl.textContent = isDone ? '✓ خلص' : ar(nowCount) + '/' + ar(it.c);
        paintAdhProgress(items, counts);
    }

    // تأكيد جوه الصفحة بدل window.confirm: الـWebView في تطبيق أندرويد مابيسألش
    // وبيرجّع false على طول، فالزر كان بيبان كأنه مش شغال.
    function armConfirm(btn, label, action) {
        var armed = false, timer = null;
        function disarm() {
            armed = false;
            if (timer) { clearTimeout(timer); timer = null; }
            btn.textContent = label;
            btn.classList.remove('is-armed');
        }
        btn.onclick = function () {
            if (!armed) {
                armed = true;
                btn.textContent = 'متأكد؟ دوس تاني';
                btn.classList.add('is-armed');
                timer = setTimeout(disarm, 8000);
                return;
            }
            disarm();
            action();
        };
    }

    armConfirm($('adhkar-reset'), 'ابدأ من الأول', function () {
        var prog = adhProgress();
        prog.g[adhState.group] = {};
        saveAdhProgress(prog);
        paintAdhkar();
    });

    /* ---------- السبحة ---------- */

    var DHIKR = ['سبحان الله', 'الحمد لله', 'الله أكبر', 'لا إله إلا الله', 'أستغفر الله',
        'لا حول ولا قوة إلا بالله', 'اللهم صلِّ على محمد'];
    var TARGETS = [{ v: 33, t: ar(33) }, { v: 99, t: ar(99) }, { v: 100, t: ar(100) }, { v: 0, t: 'مفتوح' }];
    var tas = store('app.tasbih') || { dhikr: 0, target: 33, round: 0, rounds: 0, total: 0 };
    if (typeof tas.dhikr !== 'number' || tas.dhikr < 0 || tas.dhikr >= DHIKR.length) tas.dhikr = 0;

    function saveTas() { store('app.tasbih', tas); }

    function paintTasbih() {
        var dEl = $('tasbih-dhikr');
        if (!dEl.children.length) {
            DHIKR.forEach(function (d, i) {
                var b = document.createElement('button');
                b.type = 'button'; b.className = 'seg'; b.textContent = d;
                b.setAttribute('data-d', i);
                dEl.appendChild(b);
            });
            dEl.addEventListener('click', function (e) {
                var b = e.target.closest('button[data-d]');
                if (!b) return;
                tas.dhikr = +b.getAttribute('data-d');
                tas.round = 0;
                saveTas(); paintTasbih();
            });
        }
        Array.prototype.forEach.call(dEl.children, function (b) {
            b.setAttribute('aria-pressed', String(+b.getAttribute('data-d') === tas.dhikr));
        });

        var tEl = $('tasbih-target');
        if (!tEl.children.length) {
            TARGETS.forEach(function (t) {
                var b = document.createElement('button');
                b.type = 'button'; b.className = 'seg'; b.textContent = t.t;
                b.setAttribute('data-t', t.v);
                tEl.appendChild(b);
            });
            tEl.addEventListener('click', function (e) {
                var b = e.target.closest('button[data-t]');
                if (!b) return;
                tas.target = +b.getAttribute('data-t');
                tas.round = 0;
                saveTas(); paintTasbih();
            });
        }
        Array.prototype.forEach.call(tEl.children, function (b) {
            b.setAttribute('aria-pressed', String(+b.getAttribute('data-t') === tas.target));
        });

        $('tasbih-num').textContent = ar(tas.round);
        $('tasbih-round').textContent = ar(tas.round);
        $('tasbih-rounds').textContent = ar(tas.rounds);
        $('tasbih-total').textContent = ar(tas.total);
        $('tasbih-hint').textContent = DHIKR[tas.dhikr] + (tas.target ? ' · من ' + ar(tas.target) : '');

        var arc = $('tasbih-arc');
        var C = 2 * Math.PI * 96;
        var frac = tas.target ? Math.min(1, tas.round / tas.target) : (tas.round % 100) / 100;
        arc.style.strokeDasharray = C;
        arc.style.strokeDashoffset = C * (1 - frac);

        $('tasbih-foot').textContent = tas.target
            ? 'كل ' + ar(tas.target) + ' تسبيحة بتخلص جولة، والعدّاد بيكمّل لوحده.'
            : 'الهدف مفتوح: العدد بيكمّل من غير ما يقف.';
    }

    function tapTasbih() {
        tas.round += 1;
        tas.total += 1;
        var finished = tas.target && tas.round >= tas.target;
        if (finished) {
            tas.rounds += 1;
            tas.round = 0;
            if (navigator.vibrate) { try { navigator.vibrate([20, 40, 20]); } catch (e) { /* ignore */ } }
        } else if (navigator.vibrate) {
            try { navigator.vibrate(10); } catch (e) { /* ignore */ }
        }
        saveTas();
        paintTasbih();
        if (finished) {
            var ring = $('tasbih-ring');
            ring.classList.add('is-flash');
            setTimeout(function () { ring.classList.remove('is-flash'); }, 500);
        }
    }

    $('tasbih-ring').onclick = tapTasbih;
    $('tasbih-minus').onclick = function () {
        if (tas.round > 0) tas.round -= 1;
        else if (tas.total > 0) tas.total -= 1;
        saveTas(); paintTasbih();
    };
    armConfirm($('tasbih-reset'), 'صفر العدّاد', function () {
        tas.round = 0; tas.rounds = 0; tas.total = 0;
        saveTas();
        paintTasbih();
    });

    /* ---------- مواعيد الصلاة ---------- */

    var DEFAULT_PLACE = { id: 'cairo', ar: 'القاهرة', lat: 30.0444, lon: 31.2357, tz: 'Africa/Cairo', gps: false };

    function place() {
        var p = store('app.place');
        if (!p || typeof p.lat !== 'number') return DEFAULT_PLACE;
        if (!p.tz) p.tz = 'Africa/Cairo';
        return p;
    }

    function methodId() { return store('app.method') || 'egypt'; }
    function asrHanafi() { return store('app.asr') === 1; }

    var lastTimes = null;
    var memo = {};

    // الحساب بيتكرر كل ثانية في العدّ التنازلي، فبنحفظ نتيجة كل يوم/مكان/طريقة.
    function computeToday(when) {
        var p = place();
        var d = when || new Date();
        var dp = PT.datePartsIn(p.tz, d);
        var key = [p.lat, p.lon, p.tz, methodId(), asrHanafi(), dp.y, dp.m, dp.d].join('|');
        if (memo[key]) return memo[key];
        var val = PT.compute({
            lat: p.lat, lon: p.lon, tz: p.tz,
            method: methodId(), asrHanafi: asrHanafi(),
            when: d,
        });
        var keys = Object.keys(memo);
        if (keys.length > 6) memo = {};
        memo[key] = val;
        return val;
    }

    function nextPrayerInfo() {
        var now = new Date();
        var r = computeToday(now);
        var keys = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
        for (var i = 0; i < keys.length; i++) {
            if (r.times[keys[i]].getTime() > now.getTime()) return { key: keys[i], at: r.times[keys[i]], today: r };
        }
        var tomorrow = new Date(now.getTime() + 24 * 3600 * 1000);
        var r2 = computeToday(tomorrow);
        return { key: 'fajr', at: r2.times.fajr, today: r, tomorrow: r2 };
    }

    function humanLeft(at) {
        var ms = at.getTime() - Date.now();
        if (ms < 0) ms = 0;
        var total = Math.floor(ms / 1000);
        var h = Math.floor(total / 3600);
        var m = Math.floor((total % 3600) / 60);
        if (h > 0) return ar(h) + ' ساعة و' + ar(m) + ' دقيقة';
        if (m > 0) return ar(m) + ' دقيقة';
        return ar(total % 60) + ' ثانية';
    }

    function clockLeft(at) {
        var ms = Math.max(0, at.getTime() - Date.now());
        var s = Math.floor(ms / 1000);
        return ar(pad2(Math.floor(s / 3600))) + ':' + ar(pad2(Math.floor((s % 3600) / 60))) + ':' + ar(pad2(s % 60));
    }

    function paintPrayer() {
        var p = place();
        $('p-place').textContent = p.gps ? 'موقعك' : p.ar;

        var citySel = $('p-city');
        if (!citySel.children.length) {
            var opt = document.createElement('option');
            opt.value = '';
            opt.textContent = 'اختار مدينة';
            citySel.appendChild(opt);
            PT.CITIES.forEach(function (c) {
                var o = document.createElement('option');
                o.value = c.id;
                o.textContent = c.ar;
                citySel.appendChild(o);
            });
            citySel.addEventListener('change', function () {
                var id = citySel.value;
                if (!id) return;
                var c = PT.CITIES.filter(function (x) { return x.id === id; })[0];
                if (!c) return;
                gpsError = false;
                store('app.place', { id: c.id, ar: c.ar, lat: c.lat, lon: c.lon, tz: 'Africa/Cairo', gps: false });
                refreshPrayer();
            });
        }
        citySel.value = p.gps ? '' : (p.id || '');

        var mEl = $('p-method');
        if (!mEl.children.length) {
            PT.METHODS.forEach(function (m) {
                var b = document.createElement('button');
                b.type = 'button'; b.className = 'seg'; b.textContent = m.name;
                b.setAttribute('data-m', m.id);
                mEl.appendChild(b);
            });
            mEl.addEventListener('click', function (e) {
                var b = e.target.closest('button[data-m]');
                if (!b) return;
                var id = b.getAttribute('data-m');
                store('app.method', id);
                var mapped = METHOD_TO_APP[id];
                if (mapped && typeof (bridge() || {}).setSettings === 'function') {
                    if (saveNativeSettings({ method: mapped })) appMethod = mapped;
                }
                refreshPrayer();
            });
        }
        Array.prototype.forEach.call(mEl.children, function (b) {
            b.setAttribute('aria-pressed', String(b.getAttribute('data-m') === methodId()));
        });
        $('p-method-note').textContent = methodNote();

        var asrBtn = $('p-asr');
        asrBtn.setAttribute('aria-checked', String(asrHanafi()));
        asrBtn.onclick = function () {
            store('app.asr', asrHanafi() ? 0 : 1);
            refreshPrayer();
        };

        var vEl = $('p-adhan-voices');
        if (!vEl.children.length) {
            ADHAN_VOICES.forEach(function (v) {
                var b = document.createElement('button');
                b.type = 'button'; b.className = 'seg'; b.textContent = v.name;
                b.setAttribute('data-v', v.id);
                vEl.appendChild(b);
            });
            vEl.addEventListener('click', function (e) {
                var b = e.target.closest('button[data-v]');
                if (!b) return;
                adhan.voice = b.getAttribute('data-v');
                saveAdhan(); paintPrayer();
            });
        }
        Array.prototype.forEach.call(vEl.children, function (b) {
            b.setAttribute('aria-pressed', String(b.getAttribute('data-v') === adhan.voice));
        });

        // إعدادات الأذان الكاملة في التطبيق: بتظهر بس لو التطبيق وفّر الدالة،
        // عشان نسخة المتصفح ماتوريش زرار ميت.
        var settingsBtn = $('p-adhan-settings');
        var hasAdhanScreen = !!(window.Android && typeof window.Android.openAdhanSettings === 'function');
        settingsBtn.hidden = !hasAdhanScreen;
        if (hasAdhanScreen) {
            settingsBtn.onclick = function () {
                try { window.Android.openAdhanSettings(); } catch (e) { /* الجسر مش جاهز */ }
            };
        }

        var onBtn = $('p-adhan-on');
        onBtn.setAttribute('aria-checked', String(adhan.on));
        onBtn.classList.toggle('is-on', adhan.on);
        onBtn.onclick = function () {
            adhan.on = !adhan.on;
            saveAdhan(); paintPrayer();
        };
        $('p-adhan-note').textContent = (typeof (bridge() || {}).setSettings === 'function')
            ? 'الاختيار بيتزامن مع التطبيق، والتطبيق هو اللي بيشغّل الصوت في وقته.'
            : 'الاختيار بيتحفظ على الجهاز. تشغيل صوت الأذان نفسه في تطبيق أندرويد.';

        var r = computeToday(new Date());
        lastTimes = r;
        $('p-date').textContent = 'مواعيد النهارده · ' + new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
            timeZone: p.tz, weekday: 'long', day: 'numeric', month: 'long', numberingSystem: 'latn',
        }).format(new Date());

        var rows = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];
        var now = Date.now();
        var nextKey = nextPrayerInfo();
        var listEl = $('p-list');
        listEl.innerHTML = '';
        rows.forEach(function (k) {
            var at = r.times[k];
            var passed = at.getTime() <= now;
            var row = document.createElement('div');
            row.className = 'prow' + (passed ? ' is-past' : '') + (k === 'sunrise' ? ' is-marker' : '') +
                (nextKey && nextKey.key === k ? ' is-next' : '');
            var name = document.createElement('span');
            name.className = 'pname';
            name.textContent = PT.NAMES[k];
            var time = document.createElement('span');
            time.className = 'ptime';
            time.textContent = PT.fmtTime(at, p.tz);
            row.appendChild(name);
            row.appendChild(time);
            listEl.appendChild(row);
        });

        $('p-loc-note').textContent = locNote(p);

        var gpsBtn = $('p-gps');
        gpsBtn.disabled = gpsBusy;
        gpsBtn.textContent = gpsBusy ? 'بحدّد موقعك…' : 'استخدم موقعي (GPS)';
        $('p-foot').textContent = 'الحساب على الجهاز من إحداثيات المكان، من غير أي طلب نت.';

        tickCountdown();
    }

    // بتقول بصراحة لو طريقة الصفحة مختلفة عن طريقة الأذان في التطبيق.
    function methodNote() {
        var m = PT.methodById(methodId());
        if (!appMethod) return m.note;
        var mapped = METHOD_TO_APP[methodId()];
        if (mapped && mapped === appMethod) {
            return m.note + ' ودي نفس الطريقة اللي التطبيق بيحسب بيها الأذان.';
        }
        if (!METHOD_FROM_APP[appMethod]) {
            return m.note + ' التطبيق على طريقة تانية مش من التلاتة اللي هنا، فالأذان مش هيتبع المواعيد اللي فوق — غيّرها من إعدادات الأذان في التطبيق.';
        }
        if (mapped) {
            return m.note + ' التطبيق دلوقتي على طريقة تانية، والأذان هيمشي على طريقة التطبيق مش على اللي فوق.';
        }
        return m.note + ' التطبيق مش بيدعم الطريقة دي، فالمواعيد اللي فوق محسوبة عليها بس والأذان هيفضل على طريقة التطبيق.';
    }

    function refreshPrayer() {
        paintPrayer();
        if (current === 'home') paintHome();
    }

    function tickCountdown() {
        var info = nextPrayerInfo();
        if (!info) return;
        var p = place();
        $('p-next-name').textContent = PT.NAMES[info.key];
        $('p-next-time').textContent = PT.fmtTime(info.at, p.tz);
        $('p-next-count').textContent = clockLeft(info.at) + ' · باقي ' + humanLeft(info.at);

        // شريط بين الصلاة اللي فاتت والصلاة الجاية.
        var keys = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
        var r = info.today || computeToday();
        var idx = keys.indexOf(info.key);
        var prev;
        if (idx > 0) {
            prev = r.times[keys[idx - 1]];
        } else {
            var y = computeToday(new Date(Date.now() - 24 * 3600 * 1000));
            prev = y.times.isha;
        }
        var span = info.at.getTime() - prev.getTime();
        var frac = span > 0 ? Math.min(1, Math.max(0, (Date.now() - prev.getTime()) / span)) : 0;
        $('p-bar').style.width = Math.round(frac * 100) + '%';

        if (current === 'home') {
            var chip = $('home-next');
            if (chip && !chip.hidden) {
                $('home-next-name').textContent = PT.NAMES[info.key];
                $('home-next-count').textContent = PT.fmtTime(info.at, p.tz) + ' · باقي ' + humanLeft(info.at);
            }
        }
    }

    // المواعيد مبتعتمدش على GPS خالص: المدينة الافتراضية (القاهرة) هي الأساس،
    // وGPS اختياري، ولو فشل أو اتأخر أو اتلغى بنرجع للمدينة المحفوظة/الافتراضية
    // وبقول له بالحرف هو بيحسب على إيه.
    var gpsBusy = false, gpsError = false, gpsTimer = null;

    function locNote(p) {
        if (p.gps) {
            return 'المواعيد محسوبة على موقعك (' + p.lat.toFixed(3) + '، ' + p.lon.toFixed(3) + ').';
        }
        if (gpsError) {
            return 'معرفناش نجيب موقعك، فبنحسب على ' + p.ar + '. اختار مدينة تانية من اللستة.';
        }
        if (!store('app.place')) {
            return 'المواعيد على ' + p.ar + ' افتراضيًا. اختار مدينتك من اللستة، أو دوس «استخدم موقعي».';
        }
        return 'المواعيد على ' + p.ar + '. الحساب على الجهاز، ولو عايز مدينة تانية اختارها من اللستة.';
    }

    function endGps() {
        gpsBusy = false;
        if (gpsTimer) { clearTimeout(gpsTimer); gpsTimer = null; }
    }

    $('p-gps').onclick = function () {
        if (gpsBusy) return;
        gpsBusy = true;
        gpsError = false;
        paintPrayer();

        function fail() {
            if (!gpsBusy) return;
            endGps();
            gpsError = true;
            if (place().gps) store('app.place', null);
            refreshPrayer();
        }

        function succeed(pos) {
            if (!gpsBusy) return;
            endGps();
            var tz = 'Africa/Cairo';
            try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || tz; } catch (e) { /* ignore */ }
            store('app.place', {
                id: 'gps', ar: 'موقعك', lat: pos.coords.latitude, lon: pos.coords.longitude,
                tz: tz, gps: true, accuracy: Math.round(pos.coords.accuracy || 0),
            });
            gpsError = false;
            refreshPrayer();
        }

        if (!navigator.geolocation || typeof navigator.geolocation.getCurrentPosition !== 'function') {
            fail();
            return;
        }
        gpsTimer = setTimeout(fail, 9000);
        try {
            navigator.geolocation.getCurrentPosition(succeed, fail, {
                enableHighAccuracy: false, timeout: 8000, maximumAge: 10 * 60 * 1000,
            });
        } catch (e) {
            fail();
        }
    };

    /* ---------- المؤقّت ---------- */

    setInterval(function () {
        if (current === 'prayer') tickCountdown();
        else if (current === 'home') tickCountdown();
    }, 1000);

    document.addEventListener('visibilitychange', function () {
        if (document.hidden) return;
        if (current === 'prayer') paintPrayer();
        else if (current === 'home') paintHome();
    });

    /* ---------- البداية ---------- */

    // التطبيق بينادي الدالة دي لما يرجع من شاشة الإعدادات بتاعته.
    window.QuranSettingsChanged = function () {
        var s = nativeSettings();
        if (s) {
            if (typeof s.adhanOn === 'boolean') adhan.on = s.adhanOn;
            if (typeof s.adhan === 'string' && s.adhan) {
                adhan.appVoice = s.adhan;
                adhan.voice = s.adhan;
            }
            syncMethodFromApp();
            syncThemeFromApp();
        }
        if (current === 'prayer') paintPrayer();
        else if (current === 'home') paintHome();
    };

    // لو التطبيق فتح على صفحة معيّنة (hash)، ارجع لها.
    go(viewFromHash(), false);
    paintHome();
})();
