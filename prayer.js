/* حساب مواعيد الصلاة على الجهاز — من غير أي طلب نت.
   المعادلات الفلكية القياسية (موقع الشمس: الميل ومعادلة الزمن)، زي ما بتستخدمها
   مكتبات PrayTimes المعروفة. النتيجة دايمًا لحظة UTC، والعرض بيتحوّل لتوقيت المدينة. */
window.PrayerTimes = (function () {
    'use strict';

    var DEG = Math.PI / 180;
    var rad = function (d) { return d * DEG; };
    var deg = function (r) { return r / DEG; };

    var METHODS = [
        { id: 'egypt', name: 'الهيئة المصرية', fajr: 19.5, isha: 17.5,
          note: 'الهيئة المصرية العامة للمساحة — 19.5° للفجر و17.5° للعشاء، وهي الطريقة المعتمدة في مصر.' },
        { id: 'mwl', name: 'رابطة العالم الإسلامي', fajr: 18, isha: 17,
          note: 'رابطة العالم الإسلامي — 18° للفجر و17° للعشاء.' },
        { id: 'makkah', name: 'أم القرى', fajr: 18.5, isha: 90,
          note: 'أم القرى (مكة) — 18.5° للفجر، والعشاء بعد المغرب بـ 90 دقيقة.' },
    ];

    var CITIES = [
        { id: 'cairo', ar: 'القاهرة', lat: 30.0444, lon: 31.2357 },
        { id: 'giza', ar: 'الجيزة', lat: 30.0131, lon: 31.2089 },
        { id: 'alex', ar: 'الإسكندرية', lat: 31.2001, lon: 29.9187 },
        { id: 'mansoura', ar: 'المنصورة', lat: 31.0409, lon: 31.3785 },
        { id: 'tanta', ar: 'طنطا', lat: 30.7885, lon: 31.0019 },
        { id: 'zagazig', ar: 'الزقازيق', lat: 30.5877, lon: 31.5020 },
        { id: 'damanhur', ar: 'دمنهور', lat: 31.0341, lon: 30.4682 },
        { id: 'portsaid', ar: 'بورسعيد', lat: 31.2653, lon: 32.3019 },
        { id: 'ismailia', ar: 'الإسماعيلية', lat: 30.5965, lon: 32.2715 },
        { id: 'suez', ar: 'السويس', lat: 29.9668, lon: 32.5498 },
        { id: 'damietta', ar: 'دمياط', lat: 31.4165, lon: 31.8133 },
        { id: 'kafrelsheikh', ar: 'كفر الشيخ', lat: 31.1107, lon: 30.9388 },
        { id: 'banisuef', ar: 'بني سويف', lat: 29.0661, lon: 31.0994 },
        { id: 'fayoum', ar: 'الفيوم', lat: 29.3084, lon: 30.8428 },
        { id: 'minya', ar: 'المنيا', lat: 28.1099, lon: 30.7503 },
        { id: 'asyut', ar: 'أسيوط', lat: 27.1809, lon: 31.1837 },
        { id: 'sohag', ar: 'سوهاج', lat: 26.5591, lon: 31.6957 },
        { id: 'qena', ar: 'قنا', lat: 26.1551, lon: 32.7160 },
        { id: 'luxor', ar: 'الأقصر', lat: 25.6872, lon: 32.6396 },
        { id: 'aswan', ar: 'أسوان', lat: 24.0889, lon: 32.8998 },
        { id: 'hurghada', ar: 'الغردقة', lat: 27.2579, lon: 33.8116 },
        { id: 'sharm', ar: 'شرم الشيخ', lat: 27.9158, lon: 34.3300 },
        { id: 'marsa', ar: 'مرسى مطروح', lat: 31.3543, lon: 27.2373 },
        { id: 'arish', ar: 'العريش', lat: 31.1316, lon: 33.7984 },
    ];

    var NAMES = { fajr: 'الفجر', sunrise: 'الشروق', dhuhr: 'الظهر', asr: 'العصر', maghrib: 'المغرب', isha: 'العشاء' };

    function methodById(id) {
        for (var i = 0; i < METHODS.length; i++) if (METHODS[i].id === id) return METHODS[i];
        return METHODS[0];
    }

    /* ---------- تقويم وأفلاك ---------- */

    function julian(y, m, d) {
        if (m <= 2) { y -= 1; m += 12; }
        var a = Math.floor(y / 100);
        var b = 2 - a + Math.floor(a / 4);
        return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + b - 1524.5;
    }

    // ميل الشمس ومعادلة الزمن (بالساعات) للتاريخ اليولياني المعطى.
    function sunPosition(jd) {
        var D = jd - 2451545.0;
        var g = rad(357.529 + 0.98560028 * D);
        var q = 280.459 + 0.98564736 * D;
        var L = rad(q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g));
        var e = rad(23.439 - 0.00000036 * D);
        var dec = Math.asin(Math.sin(e) * Math.sin(L));
        var ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / DEG / 15;
        var eqt = q / 15 - ra;
        eqt = ((eqt + 12) % 24 + 24) % 24 - 12; // -12..12 ساعة
        return { dec: dec, eqt: eqt };
    }

    // نصف ساعة الزاوية (بالساعات) لزاوية معينة تحت الأفق. null لو الشمس مش بتوصلها.
    function hourAngle(angleRad, latRad, decRad) {
        var cosH = (-Math.sin(angleRad) - Math.sin(latRad) * Math.sin(decRad)) / (Math.cos(latRad) * Math.cos(decRad));
        if (cosH > 1 || cosH < -1) return null;
        return Math.acos(cosH) / DEG / 15;
    }

    function arcCot(x) { return Math.atan(1 / x); }

    /* ---------- التاريخ في توقيت المدينة ---------- */

    function datePartsIn(tz, when) {
        try {
            var f = new Intl.DateTimeFormat('en-CA', {
                timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit',
            });
            var parts = f.formatToParts(when || new Date());
            var o = {};
            parts.forEach(function (p) { o[p.type] = p.value; });
            return { y: Number(o.year), m: Number(o.month), d: Number(o.day) };
        } catch (e) {
            var t = when || new Date();
            return { y: t.getFullYear(), m: t.getMonth() + 1, d: t.getDate() };
        }
    }

    /* ---------- الحساب ---------- */

    function compute(opts) {
        var lat = opts.lat, lon = opts.lon;
        var tz = opts.tz || 'Africa/Cairo';
        var method = methodById(opts.method);
        var asrFactor = opts.asrHanafi ? 2 : 1;
        var when = opts.when || new Date();

        var dp = datePartsIn(tz, when);
        var jd = julian(dp.y, dp.m, dp.d) - lon / (15 * 24);
        var sun = sunPosition(jd);
        var latRad = rad(lat);

        var noon = 12 - lon / 15 - sun.eqt; // بالساعات UTC
        var riseSet = hourAngle(rad(0.833), latRad, sun.dec);
        var fajrAngle = hourAngle(rad(method.fajr), latRad, sun.dec);
        var asrAngleRad = -arcCot(asrFactor + Math.tan(Math.abs(latRad - sun.dec)));
        var asrHA = hourAngle(asrAngleRad, latRad, sun.dec);
        var ishaFixed = method.id === 'makkah';
        var ishaAngle = ishaFixed ? null : hourAngle(rad(method.isha), latRad, sun.dec);

        // لو الشمس مش بتوصل الزاوية (خطوط عرض عالية)، نقسّم الليل بالنسبة للزاوية.
        var night = riseSet !== null ? (24 - 2 * riseSet) : 12;
        function highLatFallback(ha, angleDeg) {
            if (ha !== null) return ha;
            return night * (angleDeg / 60);
        }

        var hours = {
            fajr: noon - highLatFallback(fajrAngle, method.fajr),
            sunrise: noon - (riseSet === null ? night / 2 : riseSet),
            dhuhr: noon,
            asr: noon + (asrHA === null ? night / 2 : asrHA),
            maghrib: noon + (riseSet === null ? night / 2 : riseSet),
            isha: ishaFixed ? null : noon + highLatFallback(ishaAngle, method.isha),
        };
        if (ishaFixed) hours.isha = hours.maghrib + method.isha / 60;


        var base = Date.UTC(dp.y, dp.m - 1, dp.d, 0, 0, 0);
        var times = {};
        Object.keys(hours).forEach(function (k) {
            times[k] = new Date(base + hours[k] * 3600 * 1000);
        });

        return {
            times: times,
            date: dp,
            tz: tz,
            method: method,
            next: nextPrayer(times, when),
        };
    }

    // الصلاة الجاية من ضمن الخمس + وقت الشروق كعلامة.
    function nextPrayer(times, now) {
        var order = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];
        var t = now || new Date();
        for (var i = 0; i < order.length; i++) {
            var at = times[order[i]];
            if (at && at.getTime() > t.getTime()) return { key: order[i], at: at, tomorrow: false };
        }
        return { key: 'fajr', at: null, tomorrow: true };
    }

    var fmtCache = {};
    function fmtTime(date, tz) {
        if (!date) return '—';
        // بنقرّب لأقرب دقيقة قبل العرض: ده اللي بيطابق المواعيد المنشورة (Aladhan)،
        // والقَطع كان بيخلّي الوقت يظهر قبل وقته الحقيقي بثواني.
        var at = new Date(Math.round(date.getTime() / 60000) * 60000);
        try {
            var f = fmtCache[tz];
            if (!f) {
                f = new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
                    timeZone: tz, hour: 'numeric', minute: '2-digit', hour12: true, numberingSystem: 'latn',
                });
                fmtCache[tz] = f;
            }
            return f.format(at);
        } catch (e) {
            var h = at.getHours(), m = at.getMinutes();
            var ap = h < 12 ? 'ص' : 'م';
            var hh = h % 12; if (hh === 0) hh = 12;
            return hh + ':' + String(m).padStart(2, '0') + ' ' + ap;
        }
    }

    return {
        METHODS: METHODS, CITIES: CITIES, NAMES: NAMES,
        compute: compute, nextPrayer: nextPrayer, fmtTime: fmtTime,
        methodById: methodById, datePartsIn: datePartsIn,
    };
})();
