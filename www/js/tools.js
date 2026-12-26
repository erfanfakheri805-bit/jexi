/* Jexi - tools: everything the assistant can DO on the phone */
(function () {
  'use strict';
  const J = window.J;
  const N = () => J.native;
  const ok = (say, data) => ({ ok: true, say: say || '', data });
  const bad = (say) => ({ ok: false, say });
  const A11Y_HELP = 'برای این کار باید «کنترل صفحه» (دسترسی‌پذیری) جکسی روشن باشه. از تب «توانایی‌ها» فعالش کن.';

  async function perm(alias) {
    try {
      const st = await N().call('checkPermissions');
      if (st && st[alias] === 'granted') return true;
      const r = await N().call('requestPermissions', { permissions: [alias] });
      return !!(r && r[alias] === 'granted');
    } catch (e) { return false; }
  }
  J.perm = perm;

  // ---- caches -------------------------------------------------------------------
  let cContacts = { t: 0, list: [] };
  async function contacts() {
    if (Date.now() - cContacts.t < 600000 && cContacts.list.length) return cContacts.list;
    if (!(await perm('contacts'))) throw new Error('no_contacts_permission');
    const r = await N().call('listContacts');
    cContacts = { t: Date.now(), list: r.contacts || [] };
    return cContacts.list;
  }
  let cApps = { t: 0, list: [] };
  async function apps() {
    if (Date.now() - cApps.t < 300000 && cApps.list.length) return cApps.list;
    const r = await N().call('listApps');
    cApps = { t: Date.now(), list: r.apps || [] };
    return cApps.list;
  }

  // words people save contacts under in English
  const REL = { 'مامان': ['mom', 'mother', 'mama', 'maman', 'mum', 'مادر'], 'بابا': ['dad', 'father', 'baba', 'papa', 'پدر'], 'داداش': ['brother', 'dadash', 'bro'],
    'ابجی': ['sister', 'abji', 'sis'], 'خواهر': ['sister', 'sis'], 'برادر': ['brother', 'bro'], 'همسر': ['wife', 'husband', 'hubby'], 'عمو': ['uncle', 'amoo'],
    'خاله': ['aunt', 'khale'], 'دایی': ['uncle', 'dayi'], 'عمه': ['aunt', 'ameh'], 'مادربزرگ': ['grandma', 'granny'], 'پدربزرگ': ['grandpa'],
    'خونه': ['home', 'house'], 'محل کار': ['work', 'office'] };

  async function findContacts(q) {
    const list = await contacts();
    const qn = J.norm(q);
    const alts = (REL[qn] || []).map((x) => J.norm(x));
    const scored = list.map((c) => {
      const cn = J.norm(c.name);
      let sc = Math.max(J.score(qn, cn), J.crossScore(q, c.name));
      alts.forEach((an) => { const s2 = J.score(an, cn); if (s2 > sc) sc = s2; });
      return { item: c, score: sc };
    }).filter((x) => x.score >= 0.6).sort((x, y) => y.score - x.score);
    const seen = new Set();
    const out = [];
    for (const r of scored) {
      const key = r.item.number.replace(/[^0-9+]/g, '');
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ name: r.item.name, number: r.item.number, score: r.score });
      if (out.length >= 5) break;
    }
    return out;
  }

  async function resolveRecipient(a) {
    if (a.number) return { number: a.number, label: (a.to && !/^\+?[\d ]+$/.test(J.enDigits(a.to))) ? a.to : a.number };
    const q = (a.to || a.name || '').trim();
    if (!q) return { error: 'به کی؟' };
    const nk = J.learn.nick(q);
    if (nk && nk.number) return { number: nk.number, label: nk.name || q };
    if (/^\+?[\d ]{5,}$/.test(J.enDigits(q))) { const n = J.enDigits(q).replace(/ /g, ''); return { number: n, label: n }; }
    let found;
    try { found = await findContacts(q); } catch (e) {
      return { error: 'برای پیدا کردن مخاطب‌ها باید اجازهٔ «مخاطبین» رو بدی. از تب «توانایی‌ها» فعالش کن.' };
    }
    if (!found.length) return { error: 'مخاطبی شبیه «' + q + '» پیدا نکردم.' };
    const amb = found.length > 1 && found[0].score - found[1].score < 0.06;
    if (amb) return { choices: found.slice(0, 4) };
    return { number: found[0].number, label: found[0].name };
  }

  // ---- prepare (resolve contacts before asking for confirmation) ------------------
  async function prepare(name, a) {
    if (name === 'call') {
      const r = await resolveRecipient(a);
      if (r.error) return { error: r.error === 'به کی؟' ? 'به کی زنگ بزنم؟' : r.error };
      if (r.choices) return { choices: r.choices.map((c) => ({ label: c.name + ' · ' + c.number, args: Object.assign({}, a, { number: c.number, to: c.name }) })) };
      return { args: Object.assign({}, a, { number: r.number }), label: 'زنگ بزنم به ' + r.label + (r.label !== r.number ? ' (' + r.number + ')' : '') + '؟' };
    }
    if (name === 'sms') {
      if (!a.text) return { error: 'متن پیام چی باشه؟' };
      const r = await resolveRecipient(a);
      if (r.error) return { error: r.error === 'به کی؟' ? 'پیام رو برای کی بفرستم؟' : r.error };
      if (r.choices) return { choices: r.choices.map((c) => ({ label: c.name + ' · ' + c.number, args: Object.assign({}, a, { number: c.number, to: c.name }) })) };
      return { args: Object.assign({}, a, { number: r.number }), label: 'این پیام رو برای ' + r.label + ' بفرستم؟\n«' + a.text + '»' };
    }
    if (name === 'reply') {
      if (!a.text) return { error: 'چی بنویسم؟' };
      if (!a.to) return { error: 'جواب کدوم پیام رو بدم؟' };
      return { args: a, label: 'این جواب رو برای «' + a.to + '» بفرستم؟\n«' + a.text + '»' };
    }
    return { args: a, label: '' };
  }

  // ---- weather ------------------------------------------------------------------------
  const WCODE = { 0: 'آسمون صافه ☀️', 1: 'بیشتر صافه 🌤️', 2: 'نیمه‌ابریه ⛅', 3: 'ابریه ☁️', 45: 'مه‌آلوده 🌫️', 48: 'مه یخ‌زده 🌫️', 51: 'نم‌نم بارون 🌦️', 53: 'نم‌نم بارون 🌦️', 55: 'نم‌نم بارون 🌦️', 56: 'نم‌نم یخ‌زده', 57: 'نم‌نم یخ‌زده', 61: 'بارون ملایم 🌧️', 63: 'بارون 🌧️', 65: 'بارون شدید 🌧️', 66: 'بارون یخ‌زده', 67: 'بارون یخ‌زده', 71: 'برف ملایم 🌨️', 73: 'برف ❄️', 75: 'برف سنگین ❄️', 77: 'دانه‌های برف', 80: 'رگبار 🌦️', 81: 'رگبار 🌧️', 82: 'رگبار شدید ⛈️', 85: 'رگبار برف', 86: 'رگبار برف شدید', 95: 'رعد و برق ⛈️', 96: 'رعد و برق با تگرگ ⛈️', 99: 'رعد و برق شدید با تگرگ ⛈️' };

  async function getJson(url) {
    const r = await J.http.request({ url, timeout: 20000 });
    if (r.status < 200 || r.status >= 300) throw new Error('http_' + r.status);
    return JSON.parse(r.text);
  }

  async function weather(a) {
    let lat, lon, place = a.city || '';
    try {
      if (a.city) {
        const g = await getJson('https://geocoding-api.open-meteo.com/v1/search?count=1&language=fa&name=' + encodeURIComponent(a.city));
        if (!g.results || !g.results.length) return bad('شهری به اسم «' + a.city + '» پیدا نکردم.');
        lat = g.results[0].latitude; lon = g.results[0].longitude; place = g.results[0].name || a.city;
        J.S.profile.city = a.city; J.save();
      } else {
        let got = false;
        try {
          if (await perm('location')) { const l = await N().call('getLocation'); lat = l.lat; lon = l.lon; got = true; }
        } catch (e) { got = false; }
        if (!got) {
          if (J.S.profile.city) return weather({ city: J.S.profile.city, tomorrow: a.tomorrow });
          return bad('نمی‌دونم کجایی. بگو «هوای <اسم شهر> چطوره» تا همیشه یادم بمونه.');
        }
      }
      const w = await getJson('https://api.open-meteo.com/v1/forecast?latitude=' + lat + '&longitude=' + lon + '&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code&timezone=auto&forecast_days=2');
      const fa = (n) => J.faDigits(Math.round(n));
      if (a.tomorrow && w.daily) {
        const i = 1;
        return ok('فردا' + (place ? ' در ' + place : '') + ': ' + (WCODE[w.daily.weather_code[i]] || '') + '، بین ' + fa(w.daily.temperature_2m_min[i]) + ' تا ' + fa(w.daily.temperature_2m_max[i]) + ' درجه. احتمال بارش ' + fa(w.daily.precipitation_probability_max[i] || 0) + ' درصد.', w);
      }
      const c = w.current;
      return ok('الان' + (place ? ' در ' + place : '') + ' ' + fa(c.temperature_2m) + ' درجه‌ست (حس‌شده ' + fa(c.apparent_temperature) + ') و ' + (WCODE[c.weather_code] || '') + '. امروز بین ' + fa(w.daily.temperature_2m_min[0]) + ' تا ' + fa(w.daily.temperature_2m_max[0]) + ' درجه می‌شه و احتمال بارش ' + fa(w.daily.precipitation_probability_max[0] || 0) + ' درصده.', w);
    } catch (e) {
      return bad('نتونستم هواشناسی رو بگیرم؛ احتمالاً اینترنت یا سرویس مشکل داره.');
    }
  }

  // ---- screen helpers -------------------------------------------------------------------
  const DANGER = /(پرداخت|خرید نهایی|تایید نهایی|انتقال وجه|انتقال پول|حذف حساب|پاک کردن همه|pay now|purchase|buy now|transfer|delete account|confirm payment)/i;
  async function a11y(fn) {
    try { return await fn(); } catch (e) {
      if (String(e && (e.message || e)).indexOf('a11y_off') >= 0) return bad(A11Y_HELP);
      return bad('این کار روی صفحه انجام نشد.');
    }
  }

  // ---- tools ------------------------------------------------------------------------------
  const T = {};

  T.flashlight = async (a) => a11yLess(async () => {
    const r = await N().call('flashlight', a.on === true || a.on === false ? { on: a.on } : {});
    return ok(r.on ? 'چراغ قوه روشن شد 🔦' : 'چراغ قوه خاموش شد.');
  }, 'نتونستم چراغ قوه رو کنترل کنم؛ شاید این گوشی فلش نداره.');

  async function a11yLess(fn, msg) { try { return await fn(); } catch (e) { return bad(msg); } }

  T.call = async (a) => a11yLess(async () => {
    await perm('call');
    const r = await N().call('dial', { number: a.number, direct: true });
    return ok(r.direct ? 'دارم زنگ می‌زنم 📞' : 'شماره‌گیر رو باز کردم؛ چون اجازهٔ «تماس مستقیم» نداده بودی، خودت دکمهٔ تماس رو بزن.');
  }, 'نتونستم تماس بگیرم.');

  T.sms = async (a) => a11yLess(async () => {
    await perm('sms');
    const r = await N().call('sendSms', { number: a.number, text: a.text });
    if (r.sent) return ok('پیام فرستاده شد ✉️');
    return ok('برنامهٔ پیامک رو با متن آماده باز کردم؛ چون اجازهٔ «ارسال پیامک» نداده بودی، خودت دکمهٔ ارسال رو بزن.');
  }, 'نتونستم پیام بفرستم.');

  T.alarm = async (a) => a11yLess(async () => {
    await N().call('setAlarm', { hour: a.h, minute: a.m, message: a.label || 'جکسی' });
    return ok('آلارم ساعت ' + J.faDigits(String(a.h).padStart(2, '0') + ':' + String(a.m).padStart(2, '0')) + ' تنظیم شد ⏰');
  }, 'نتونستم آلارم بذارم.');

  T.timer = async (a) => a11yLess(async () => {
    await N().call('setTimer', { seconds: a.sec, message: a.label || 'جکسی' });
    const m = Math.floor(a.sec / 60), s = a.sec % 60;
    return ok('تایمر ' + (m ? J.faDigits(m) + ' دقیقه ' : '') + (s ? J.faDigits(s) + ' ثانیه' : '') + ' شروع شد ⏳');
  }, 'نتونستم تایمر بذارم.');

  T.remind = async (a) => {
    try {
      const LN = N().ln();
      if (!LN) return bad('اعلان محلی روی این نسخه در دسترس نیست.');
      let p = await LN.checkPermissions();
      if (p.display !== 'granted') p = await LN.requestPermissions();
      if (p.display !== 'granted') return bad('برای یادآوری باید اجازهٔ «اعلان» رو بدی.');
      const id = Math.floor((Date.now() / 1000) % 2000000000) + Math.floor(Math.random() * 1000);
      const d = new Date(a.at);
      const sched = a.repeat === 'day' ? { on: { hour: d.getHours(), minute: d.getMinutes() }, allowWhileIdle: true } : { at: new Date(a.at), allowWhileIdle: true };
      await LN.schedule({ notifications: [{ id, title: J.S.profile.aiName || 'جکسی', body: a.text || 'یادآوری', schedule: sched, smallIcon: 'ic_stat_jexi', extra: { type: 'reminder' } }] });
      J.S.reminders.push({ id, text: a.text, at: a.at, repeat: a.repeat || '' });
      J.save();
      if (a.repeat === 'day') return ok('باشه! هر روز ساعت ' + J.faDigits(J.fmtTimeFa(d)) + ' یادآوری می‌کنم: «' + (a.text || '') + '» 🔔');
      return ok('باشه! ' + J.fmtDateFa(d) + ' ساعت ' + J.faDigits(J.fmtTimeFa(d)) + ' یادآوری می‌کنم: «' + (a.text || '') + '» 🔔');
    } catch (e) { return bad('نتونستم یادآوری رو تنظیم کنم.'); }
  };

  T.open_app = async (a) => {
    try {
      const q = a.name || a.app || '';
      const list = await apps();
      const n = J.norm(q);
      let best = null;
      const ALIAS = { 'اینستاگرام': ['instagram'], 'اینستا': ['instagram'], 'تلگرام': ['telegram'], 'واتساپ': ['whatsapp'], 'واتس اپ': ['whatsapp'], 'یوتیوب': ['youtube'], 'کروم': ['chrome'], 'گوگل': ['googlequicksearchbox', 'google'], 'جیمیل': ['gmail', '.gm'], 'نقشه': ['maps', 'neshan', 'balad'], 'گوگل مپ': ['maps'], 'دوربین': ['camera'], 'تنظیمات': ['settings'], 'ماشین حساب': ['calculator'], 'تقویم': ['calendar'], 'ساعت': ['clock'], 'گالری': ['gallery', 'photos'], 'مخاطبین': ['contacts'], 'شماره گیر': ['dialer'], 'پیامک': ['messaging', 'messages', 'mms'], 'اسپاتیفای': ['spotify'], 'توییتر': ['twitter'], 'ایکس': ['twitter'], 'فیسبوک': ['facebook'], 'لینکدین': ['linkedin'], 'زوم': ['zoom'], 'نتفلیکس': ['netflix'], 'اسنپ': ['snapp'], 'دیوار': ['divar'], 'بازار': ['bazaar'], 'کافه بازار': ['bazaar'], 'مایکت': ['myket'], 'روبیکا': ['rubika'], 'ایتا': ['eitaa'], 'بله': ['bale'], 'سروش': ['soroush'], 'فایل ها': ['files', 'documentsui'], 'ضبط صدا': ['recorder'], 'پلی استور': ['vending'] };
      const kws = ALIAS[n];
      if (kws) {
        for (const k of kws) {
          const hit = list.find((x) => (x.pkg + ' ' + x.label).toLowerCase().indexOf(k) >= 0);
          if (hit) { best = hit; break; }
        }
      }
      if (!best) {
        const ranked = J.rankX(q, list, (x) => x.label, 0.6);
        if (ranked.length) best = ranked[0].item;
      }
      if (!best) return bad('برنامه‌ای به اسم «' + q + '» روی گوشی پیدا نکردم.');
      await N().call('launchApp', { pkg: best.pkg });
      return ok(best.label + ' رو باز کردم 🚀');
    } catch (e) { return bad('نتونستم برنامه رو باز کنم.'); }
  };

  T.settings = async (a) => a11yLess(async () => {
    await N().call('openSettings', { page: a.page || 'settings' });
    const names = { wifi: 'وای‌فای', bluetooth: 'بلوتوث', airplane: 'حالت هواپیما', data: 'داده همراه', location: 'موقعیت مکانی', display: 'نمایشگر', sound: 'صدا', battery: 'باتری', storage: 'حافظه', dnd: 'مزاحم نشوید', settings: 'تنظیمات' };
    return ok('صفحهٔ ' + (names[a.page] || 'تنظیمات') + ' رو باز کردم' + (a.turn ? '؛ اندروید اجازه نمیده برنامه‌ها خودشون خاموش/روشنش کنن، یه لمس بزن.' : '.'));
  }, 'نتونستم تنظیمات رو باز کنم.');

  T.volume = async (a) => a11yLess(async () => {
    const r = await N().call('volume', { action: a.action || 'up', percent: a.percent, stream: a.stream || 'music' });
    return ok('صدا الان ' + J.faDigits(r.percent) + ' درصده 🔊');
  }, 'نتونستم صدا رو تغییر بدم (شاید حالت مزاحم نشوید فعاله).');

  T.media = async (a) => a11yLess(async () => {
    await N().call('mediaKey', { key: a.key || 'play_pause' });
    return ok({ next: 'آهنگ بعدی ⏭️', previous: 'آهنگ قبلی ⏮️', pause: 'مکث شد ⏸️', play: 'پخش شد ▶️', play_pause: 'انجام شد 🎵' }[a.key || 'play_pause']);
  }, 'نتونستم پخش‌کننده رو کنترل کنم.');

  T.search = async (a) => a11yLess(async () => { await N().call('webSearch', { query: a.q }); return ok('دارم «' + a.q + '» رو جستجو می‌کنم 🔎'); }, 'نتونستم جستجو کنم.');
  T.maps = async (a) => a11yLess(async () => { await N().call('openMaps', { query: a.q }); return ok('نقشه رو برای «' + a.q + '» باز کردم 🗺️'); }, 'نتونستم نقشه رو باز کنم.');
  T.open_url = async (a) => a11yLess(async () => { await N().call('openUrl', { url: a.url }); return ok('باز کردم.'); }, 'نتونستم لینک رو باز کنم.');
  T.camera = async (a) => a11yLess(async () => { await N().call('openCamera', { video: !!a.video }); return ok(a.video ? 'دوربین فیلم‌برداری رو باز کردم 🎥' : 'دوربین رو باز کردم 📷'); }, 'نتونستم دوربین رو باز کنم.');
  T.share = async (a) => a11yLess(async () => { await N().call('shareText', { text: a.text }); return ok('باشه، منوی اشتراک‌گذاری باز شد.'); }, 'نتونستم اشتراک‌گذاری کنم.');
  T.copy = async (a) => a11yLess(async () => { await N().call('copyText', { text: a.text }); return ok('کپی شد 📋'); }, 'نتونستم کپی کنم.');

  T.battery = async () => a11yLess(async () => {
    const r = await N().call('getDeviceInfo');
    if (r.battery < 0) return bad('نتونستم باتری رو بخونم.');
    return ok('باتری ' + J.faDigits(r.battery) + ' درصده' + (r.charging ? ' و داره شارژ می‌شه 🔌' : (r.battery <= 20 ? ' — کم شده، شارژر رو وصل کن 🪫' : '.')), r);
  }, 'نتونستم باتری رو بخونم.');

  T.time = async () => ok('ساعت ' + J.faDigits(J.fmtTimeFa(new Date())) + ' است.');
  T.date = async () => ok('امروز ' + J.fmtDateFa(new Date()) + ' است.');
  T.weather = weather;

  T.notifications = async () => {
    try {
      const r = await N().call('getNotifications');
      if (!r.enabled) return bad('برای خوندن اعلان‌ها باید «دسترسی به اعلان‌ها» رو برای جکسی روشن کنی. از تب «توانایی‌ها» فعالش کن.');
      if (!r.items.length) return ok('الان هیچ اعلان تازه‌ای نداری 🎉', r);
      const items = r.items.slice(0, 8).map((n) => n.app + ': ' + (n.title ? n.title + ' — ' : '') + n.text);
      return ok('اعلان‌هات (' + J.faDigits(r.items.length) + ' تا):\n' + items.join('\n'), r);
    } catch (e) { return bad('نتونستم اعلان‌ها رو بخونم.'); }
  };

  T.reply = async (a) => {
    if (!J.native.has('JexiMsg')) return bad('جواب دادن به پیام‌ها تو این بیلد نیست (نسخهٔ ساده ساخته شده).');
    try {
      const r = await J.native.callPlug('JexiMsg', 'reply', { to: a.to || '', text: a.text || '' });
      if (r.ok) return ok('جواب رو فرستادم ✉️');
      if (r.reason === 'listener_off') return bad('برای جواب دادن به پیام‌ها باید «خواندن اعلان‌ها» برای جکسی روشن باشه. از تب «توانایی‌ها» فعالش کن.');
      return bad('پیام تازه‌ای از «' + (a.to || 'این شخص') + '» پیدا نکردم که بشه جوابش رو داد (اعلانش باید هنوز تو نوار اعلان‌ها باشه و دکمهٔ «پاسخ» داشته باشه).');
    } catch (e) { return bad('نتونستم جواب بدم.'); }
  };

  T.messages = async () => {
    if (J.native.has('JexiMsg')) {
      try {
        const r = await J.native.callPlug('JexiMsg', 'list', { limit: 8 });
        if (!r.enabled) return bad('برای خوندن پیام‌ها باید «خواندن اعلان‌ها» رو برای جکسی روشن کنی. از تب «توانایی‌ها» فعالش کن.');
        if (!r.items.length) return ok('پیام تازه‌ای نیومده 🎉', r);
        return ok('پیام‌های اخیر:\n' + r.items.map((m) => '• ' + m.sender + ' (' + m.app + '): ' + m.text).join('\n') + '\n\nبرای جواب بگو: «به ' + r.items[0].sender + ' جواب بده …»', r);
      } catch (e) { /* fall back to plain notifications */ }
    }
    return T.notifications();
  };

  // notes / memory / tasks
  T.note = async (a) => {
    if (a.op === 'list') {
      const n = J.S.notes;
      if (!n.length) return ok('هنوز یادداشتی نداری.');
      return ok('یادداشت‌هات:\n' + n.slice(-10).map((x, i) => J.faDigits(i + 1) + '. ' + x.text).join('\n'));
    }
    if (!a.text) return bad('چی رو یادداشت کنم؟');
    J.S.notes.push({ id: J.uid(), text: a.text, t: Date.now() });
    J.save();
    return ok('یادداشت شد 📝');
  };
  T.remember = async (a) => {
    if (!a.text) return bad('چی رو یادم بمونه؟');
    J.S.facts.push({ text: a.text, t: Date.now() });
    if (J.S.facts.length > 60) J.S.facts = J.S.facts.slice(-60);
    J.save();
    return ok('یادم موند ✅');
  };
  T.task = async (a) => {
    const t = J.S.tasks;
    if (a.op === 'add') { if (!a.text) return bad('کار چی باشه؟'); t.push({ id: J.uid(), text: a.text, done: false, t: Date.now() }); J.save(); return ok('به کارهات اضافه شد ✅'); }
    if (a.op === 'done') { const open = t.filter((x) => !x.done); const x = open[a.n - 1]; if (!x) return bad('کار شمارهٔ ' + J.faDigits(a.n) + ' رو پیدا نکردم.'); x.done = true; J.save(); return ok('عالی! «' + x.text + '» انجام شد 🎉'); }
    const open = t.filter((x) => !x.done);
    if (!open.length) return ok('کار باز نداری. آفرین! 🎉');
    return ok('کارهای باز:\n' + open.map((x, i) => J.faDigits(i + 1) + '. ' + x.text).join('\n') + '\n(بگو «کار شماره ۱ انجام شد»)');
  };

  // screen control (accessibility)
  let lastScreen = { nodes: [], pkg: '' };
  T.screen_read = async () => a11y(async () => {
    const r = await N().call('a11yRead', { max: 80 });
    lastScreen = r;
    const lines = (r.nodes || []).filter((n) => n.t && !n.p).slice(0, 30).map((n) => n.t);
    return ok(lines.length ? 'روی صفحه این‌ها رو می‌بینم: ' + lines.join('، ') : 'چیز خاصی روی صفحه نمی‌بینم.', r);
  });
  T.screen_click = async (a) => a11y(async () => {
    const r = await N().call('a11yRead', { max: 150 });
    lastScreen = r;
    if (a.index !== undefined && a.index !== null) {
      const t = await N().call('a11yTapIndex', { index: +a.index });
      return t.ok ? ok('زدم.') : bad('نتونستم بزنم.');
    }
    const q = a.text || '';
    const cand = (r.nodes || []).filter((n) => n.t);
    const ranked = J.rank(q, cand, (n) => n.t, 0.5);
    if (ranked.length) {
      if (DANGER.test(ranked[0].item.t) && !a.confirmed) return bad('این دکمه («' + ranked[0].item.t + '») به پرداخت یا انتقال مربوطه؛ خودت بزنش.');
      const t = await N().call('a11yTapIndex', { index: ranked[0].item.i });
      if (t.ok) return ok('روی «' + ranked[0].item.t + '» زدم.');
    }
    const t2 = await N().call('a11yClickText', { text: q });
    return t2.ok ? ok('زدم.') : bad('«' + q + '» رو روی صفحه پیدا نکردم.');
  });
  T.screen_type = async (a) => a11y(async () => {
    const t = await N().call('a11yType', { text: a.text || '' });
    return t.ok ? ok('تایپ شد ⌨️') : bad('کادر متنی پیدا نکردم (یا فیلد رمز بود که تایپ نمی‌کنم).');
  });
  T.screen_scroll = async (a) => a11y(async () => {
    const t = await N().call('a11yScroll', { dir: a.dir === 'up' ? 'up' : 'down' });
    return t.ok ? ok('اسکرول شد.') : bad('نتونستم اسکرول کنم.');
  });
  T.system = async (a) => a11y(async () => {
    const t = await N().call('a11yGlobal', { action: a.action });
    return t.ok ? ok('انجام شد.') : bad('این کار روی این نسخهٔ اندروید ممکن نیست.');
  });

  // ---- registry -----------------------------------------------------------------------------
  const RISKY = new Set(['call', 'sms', 'reply']);
  const NAMES = Object.keys(T);

  function normArgs(name, a) {
    a = Object.assign({}, a || {});
    if (name === 'reply') { if (!a.to && a.name) a.to = a.name; if (!a.text && a.message) a.text = a.message; }
    if (name === 'call' || name === 'sms') { if (!a.to && a.name) a.to = a.name; if (!a.to && a.number) a.to = a.number; if (!a.text && a.body) a.text = a.body; if (!a.text && a.message) a.text = a.message; }
    if (name === 'alarm') { if (a.h == null && a.hour != null) a.h = +a.hour; if (a.m == null && a.minute != null) a.m = +a.minute; if (a.m == null) a.m = 0; }
    if (name === 'timer' && a.sec == null) { if (a.seconds != null) a.sec = +a.seconds; else if (a.minutes != null) a.sec = Math.round(+a.minutes * 60); }
    if (name === 'open_app' && !a.name) a.name = a.app || a.q;
    if (name === 'search' && !a.q) a.q = a.query || a.text;
    if (name === 'maps' && !a.q) a.q = a.query || a.place;
    if (name === 'remind') {
      if (!a.at) {
        if (a.in_min != null) a.at = Date.now() + Math.round(+a.in_min * 60000);
        else if (a.when) { const t = Date.parse(String(a.when).replace(' ', 'T')); if (!isNaN(t)) a.at = t; }
      } else if (typeof a.at === 'string') { const t = Date.parse(a.at.replace(' ', 'T')); if (!isNaN(t)) a.at = t; }
    }
    if (name === 'note' && !a.op) a.op = a.text ? 'add' : 'list';
    if (name === 'task' && !a.op) a.op = a.text ? 'add' : 'list';
    return a;
  }

  /** Execute a tool. Risky tools (call/sms) first resolve the contact and, when
   *  "ask before acting" is on, return {confirm} instead of acting immediately. */
  async function act(name, args, opts) {
    opts = opts || {};
    if (!T[name]) return bad('این کار رو بلد نیستم: ' + name);
    const a = normArgs(name, args);
    if (RISKY.has(name)) {
      const p = await prepare(name, a);
      if (p.error) return bad(p.error);
      if (p.choices) return { ok: true, choices: p.choices, tool: name };
      if (J.S.settings.confirm && !opts.confirmed) return { ok: true, confirm: { tool: name, args: p.args, label: p.label } };
      return T[name](p.args);
    }
    try { return await T[name](a); } catch (e) { J.logErr('tool:' + name, e); return bad('این کار انجام نشد.'); }
  }

  J.tools = { run: T, act, prepare, names: NAMES, contacts, apps, findContacts, lastScreen: () => lastScreen, A11Y_HELP };
})();
