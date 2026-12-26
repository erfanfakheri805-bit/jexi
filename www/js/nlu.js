/* Jexi - offline Persian command understanding (no AI needed for everyday commands) */
(function () {
  'use strict';
  const J = window.J;
  const N = J.norm;

  // ------------------------------------------------------------------ time helpers
  const WD = [
    ['یکشنبه', 'wdsun', 0], ['یک شنبه', 'wdsun', 0],
    ['دوشنبه', 'wdmon', 1], ['دو شنبه', 'wdmon', 1],
    ['سه شنبه', 'wdtue', 2], ['سهشنبه', 'wdtue', 2],
    ['چهارشنبه', 'wdwed', 3], ['چهار شنبه', 'wdwed', 3],
    ['پنجشنبه', 'wdthu', 4], ['پنج شنبه', 'wdthu', 4],
    ['جمعه', 'wdfri', 5],
    ['شنبه', 'wdsat', 6],
  ];
  const WD_NUM = { wdsun: 0, wdmon: 1, wdtue: 2, wdwed: 3, wdthu: 4, wdfri: 5, wdsat: 6 };

  function protectWeekdays(n) {
    let s = ' ' + n + ' ';
    for (const [name, tok] of WD) s = s.split(' ' + name + ' ').join(' ' + tok + ' ');
    return s.trim();
  }

  function partOfDay(d) {
    if (/(^| )(صبح|بامداد|سحر)( |$)/.test(d)) return 'am';
    if (/(^| )ظهر( |$)/.test(d)) return 'noon';
    if (/(^| )(عصر|بعد ?از ?ظهر|بعدازظهر|غروب)( |$)/.test(d)) return 'pm';
    if (/(^| )شب( |$)/.test(d)) return 'night';
    return '';
  }

  function to24(h, part, now, preferAm) {
    if (h > 24) return null;
    if (h === 24) return 0;
    if (part === 'am') return h === 12 ? 0 : h;
    if (part === 'noon') return h >= 1 && h <= 4 ? h + 12 : 12;
    if (part === 'pm') return h < 12 ? h + 12 : h;
    if (part === 'night') {
      if (h === 12) return 0;
      if (h >= 5 && h <= 11) return h + 12;
      return h;
    }
    if (h > 12 || h === 0 || h === 12) return h;
    if (preferAm) return h;
    return h >= 7 ? h : h + 12; // 1..6 -> afternoon, 7..11 -> morning
  }

  /** d = normalised + digits; returns {h,m} or null. opts.allowBare lets a lone number be an hour. */
  function parseClock(d, opts) {
    opts = opts || {};
    const now = opts.now || new Date();
    const part = partOfDay(d);
    let m;
    m = d.match(/ربع به (\d{1,2})/);
    if (m) {
      let h = to24(+m[1], part, now, opts.preferAm);
      if (h === null) return null;
      h = (h + 23) % 24;
      return { h, m: 45 };
    }
    m = d.match(/(\d{1,2}) دقیقه به (\d{1,2})/);
    if (m && /ساعت/.test(d)) {
      let h = to24(+m[2], part, now, opts.preferAm);
      if (h === null) return null;
      return { h: (h + 23) % 24, m: 60 - +m[1] };
    }
    m = d.match(/(?:ساعت )?(\d{1,2}):(\d{2})/);
    if (m) {
      const h = to24(+m[1], part, now, opts.preferAm);
      if (h === null || +m[2] > 59) return null;
      return { h, m: +m[2] };
    }
    m = d.match(/ساعت (\d{1,2})(?: و (نیم|ربع|(\d{1,2}) دقیقه))?/);
    if (!m) m = d.match(/(?:^| )(\d{1,2}) و (نیم|ربع)( |$)/);
    if (!m && (part || opts.allowBare)) m = d.match(/(?:^| )(\d{1,2})(?: و (نیم|ربع|(\d{1,2}) دقیقه))?(?: |$)/);
    if (m) {
      const h = to24(+m[1], part, now, opts.preferAm);
      if (h === null) return null;
      let mi = 0;
      if (m[2] === 'نیم') mi = 30;
      else if (m[2] === 'ربع') mi = 15;
      else if (m[3]) mi = +m[3];
      return { h, m: mi };
    }
    return null;
  }

  /** "10 دقیقه" / "نیم ساعت" / "1 ساعت و نیم" -> seconds or null */
  function parseDuration(d) {
    let sec = 0;
    let found = false;
    const re = /(\d+(?:\.\d+)?|نیم|ربع) ?(ساعت|دقیقه|ثانیه)( و نیم)?/g;
    let m;
    while ((m = re.exec(d))) {
      const v = m[1] === 'نیم' ? 0.5 : m[1] === 'ربع' ? 0.25 : parseFloat(m[1]);
      const mult = m[2] === 'ساعت' ? 3600 : m[2] === 'دقیقه' ? 60 : 1;
      sec += v * mult;
      if (m[3]) sec += mult / 2;
      found = true;
    }
    return found ? Math.round(sec) : null;
  }

  /** returns {date, assumed} or null */
  function parseWhen(d, now) {
    now = now || new Date();
    const isRel = /(^| )(دیگه|دیگر|بعد|دیگ)( |$)/.test(d);
    const dur = parseDuration(d);
    if (dur !== null && isRel && !/ساعت \d/.test(d)) {
      return { date: new Date(now.getTime() + dur * 1000), assumed: false };
    }
    let dayOff = null;
    if (/(^| )پس ?فردا( |$)/.test(d)) dayOff = 2;
    else if (/(^| )فردا( |$)/.test(d)) dayOff = 1;
    else if (/(^| )امروز( |$)/.test(d)) dayOff = 0;
    const mDays = d.match(/(\d+) روز (دیگه|دیگر|بعد)/);
    if (mDays) dayOff = +mDays[1];
    const wd = d.match(/wd(sun|mon|tue|wed|thu|fri|sat)/);
    if (wd) {
      const target = WD_NUM['wd' + wd[1]];
      let diff = (target - now.getDay() + 7) % 7;
      if (diff === 0) diff = 7;
      dayOff = diff;
    }
    if (/هفته (بعد|دیگه)/.test(d) && dayOff === null) dayOff = 7;
    const clock = parseClock(d, { now, allowBare: dayOff !== null });
    if (!clock && dayOff === null) return null;
    const base = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9, 0, 0, 0);
    let assumed = false;
    if (clock) {
      base.setHours(clock.h, clock.m, 0, 0);
    } else {
      assumed = true;
    }
    base.setDate(base.getDate() + (dayOff || 0));
    if ((dayOff === null || dayOff === 0) && clock && base.getTime() <= now.getTime() && !partOfDay(d) && clock.h >= 1 && clock.h <= 11) {
      const pm = new Date(base.getTime());
      pm.setHours(clock.h + 12);
      if (pm.getTime() > now.getTime()) base.setTime(pm.getTime());
    }
    if (dayOff === null && base.getTime() <= now.getTime()) base.setDate(base.getDate() + 1);
    return { date: base, assumed };
  }

  function stripTimePhrases(n) {
    let s = ' ' + n + ' ';
    const pats = [
      / (امروز|فردا|پس ?فردا|wd[a-z]{3}|هفته بعد|هفته دیگه|صبح|ظهر|عصر|شب|غروب|بامداد|بعد ?از ?ظهر) /g,
      / ساعت \d{1,2}(:\d{2})?( و (نیم|ربع|\d{1,2} دقیقه))? /g,
      / \d{1,2}:\d{2} /g,
      / \d+ (روز|ساعت|دقیقه|ثانیه) (دیگه|دیگر|بعد|دیگ)? /g,
      / (نیم|ربع) ساعت (دیگه|دیگر|بعد)? /g,
      / (دیگه|دیگر) /g,
    ];
    for (let k = 0; k < 3; k++) for (const p of pats) s = s.replace(p, ' ');
    return s.replace(/\s+/g, ' ').trim();
  }

  // ------------------------------------------------------------------ small helpers
  const FILLER_START = ['هی', 'ای', 'اوی', 'لطفا', 'خب', 'ببین', 'راستی', 'حالا', 'خوب', 'اره', 'یه', 'یک'];
  const FILLER_END = ['لطفا', 'ممنون', 'جان', 'عزیزم', 'جونم', 'دیگه', 'بعدا', 'باشه', 'خب', 'مرسی'];

  function cleanEdges(s, env) {
    const names = [N((env && env.aiName) || 'جکسی'), 'جکسی', 'دستیار', 'جکسی جان'];
    let t = s.split(' ');
    let guard = 0;
    while (t.length > 1 && guard++ < 6) {
      const first = t[0];
      if (FILLER_START.includes(first) && first !== 'یه' && first !== 'یک') t.shift();
      else if (names.includes(first)) t.shift();
      else break;
    }
    guard = 0;
    while (t.length > 1 && guard++ < 4 && FILLER_END.includes(t[t.length - 1])) t.pop();
    return t.join(' ');
  }

  function removeWords(s, words) {
    const set = new Set(words);
    return s.split(' ').filter((w) => !set.has(w)).join(' ').trim();
  }

  const PARTICLES = ['به', 'با', 'برای', 'رو', 'را', 'یه', 'یک', 'لطفا', 'الان', 'همین', 'حالا', 'بعد', 'شماره', 'تلفن', 'تماس', 'زنگ', 'که', 'از', 'تو', 'توی', 'در', 'ی'];

  // ------------------------------------------------------------------ rules
  const RULES = [];
  const rule = (id, fn) => RULES.push({ id, fn });

  rule('talk_crisis', (c) => (/(خودکشی|خودمو بکشم|خودم رو بکشم|نمیخوام زنده باشم|نمی خوام زنده باشم|بمیرم بهتره|دوست دارم بمیرم|به خودم اسیب|خودزنی|خودم رو اذیت کنم)/.test(c.n) ? { kind: 'crisis' } : null));

  rule('stop', (c) => (/^(ساکت شو|ساکت|بس کن|بسه|استپ|stop|کافیه|وایسا|خفه شو)$/.test(c.n) ? {} : null));

  rule('flashlight', (c) => {
    if (!/(چراغ ?قوه|فلش|فلاش|مشعل|چراغ گوشی)/.test(c.n)) return null;
    if (/(مموری|بک|درایو)/.test(c.n)) return null;
    const off = /(خاموش|قطع|غیر ?فعال|ببند)/.test(c.n);
    const on = /(روشن|بزن|فعال|بیار)/.test(c.n);
    return { on: off ? false : on ? true : null };
  });

  rule('alarm', (c) => {
    const explicit = /(الارم|بیدارم کن|بیدار کن|بیدارم|زنگ (?:بذار|بزار)|ساعت زنگ|زنگ ساعت)/.test(c.n);
    const hasTime = /(ساعت \d|\d{1,2}:\d{2}|(^| )(صبح|ظهر|عصر|شب) |\d+ و (نیم|ربع))/.test(c.d);
    const ringAt = /زنگ (?:بزن|بزنی)/.test(c.n) && /ساعت \d|\d{1,2}:\d{2}/.test(c.d);
    if (!explicit && !ringAt) return null;
    if (!hasTime) return { h: null, m: null };
    const wake = /بیدار/.test(c.n);
    const clock = parseClock(c.d, { preferAm: wake, allowBare: true });
    if (!clock) return { h: null, m: null };
    return { h: clock.h, m: clock.m, label: wake ? 'بیدار شو' : 'جکسی' };
  });

  rule('timer', (c) => {
    const hasTimer = /(تایمر|زمان ?سنج|شمارش معکوس)/.test(c.n);
    const rel = /(دیگه|دیگر|بعد)/.test(c.n) && /(زنگ|بیدار|خبرم|صدام|اعلام)/.test(c.n) && !/یادم/.test(c.n);
    if (!hasTimer && !rel) return null;
    const sec = parseDuration(c.d);
    if (sec === null) return hasTimer ? { sec: null } : null;
    return { sec };
  });

  rule('remind', (c) => {
    if (!/(یادم بنداز|یادم بیار|یاداوری|یاداوری|یاد اوری|یادم نره|خبرم کن|بهم یاداوری|یادم بده)/.test(c.n)) return null;
    const when = parseWhen(c.d, c.now);
    let text = c.d.replace(/(یادم بنداز|یادم بیار|یاداوری کن|یاداوری|یاداوری|یاد اوری|یادم نره|خبرم کن|بهم یاداوری کن|یادم بده)/g, ' ');
    text = stripTimePhrases(text.replace(/\s+/g, ' ').trim());
    text = removeWords(text, ['که', 'رو', 'کن', 'منو', 'بهم', 'من']).trim();
    text = removeWords(text, ['هر', 'روز', 'هرروز']).trim();
    return { text, at: when ? when.date.getTime() : null, assumed: when ? when.assumed : false, repeat: /(^| )(هر ?روز)( |$)/.test(c.n) ? 'day' : '' };
  });

  rule('call', (c) => {
    const v = /(زنگ بزنم|زنگ بزنی|زنگ بزن|تماس بگیرم|تماس بگیر|تلفن بزن|تلفن کن|شماره بگیر|کال بگیر|کال کن|تماس برقرار کن)/;
    const num = c.d.match(/(\+?\d[\d ]{4,14}\d)/);
    const dialNum = num && /(شماره|زنگ|تماس|تلفن)/.test(c.n) && /(بگیر|بزن|بگیرش|کن)/.test(c.n);
    if (!v.test(c.n) && !dialNum) return null;
    let rest = c.n.replace(new RegExp(v.source, 'g'), ' ').replace(/ بگیرش| بگیر/g, ' ');
    rest = removeWords(rest, PARTICLES);
    if (num && rest.replace(/[\d +]/g, '').trim() === '') return { number: num[1].replace(/ /g, '') };
    return { name: rest.trim() };
  });

  rule('sms', (c) => {
    if (!/(پیامک|اس ام اس|sms|پیام)/.test(c.n)) return null;
    if (!/(بده|بفرست|بزن|بنویس|ارسال|بفرستم|بفرستی)/.test(c.n)) return null;
    let m = c.n.match(/^(?:به|برای)\s+(.+?)\s+(?:یه |یک )?(?:پیامک|پیام|اس ام اس|sms)\s*(?:رو )?(?:بده|بفرست|بفرستم|بزن|بنویس|ارسال کن)(?:\s+(?:که|و بگو|بگو|با متن|متنش))?\s*(.*)$/);
    if (m) return { to: m[1].trim(), text: (m[2] || '').trim() };
    m = c.n.match(/^(?:یه |یک )?(?:پیامک|پیام|اس ام اس|sms)\s+(?:بده|بفرست|بزن|بنویس|ارسال کن)\s+(?:به|برای)\s+(.+)$/);
    if (m) {
      const m2 = m[1].match(/^(.+?)\s+(?:که|و بگو|بگو|با متن)\s+(.*)$/);
      if (m2) return { to: m2[1].trim(), text: m2[2].trim() };
      const words = m[1].trim().split(' ');
      const TITLES = ['دکتر', 'مهندس', 'اقا', 'خانم', 'استاد', 'حاج', 'سید', 'دایی', 'عمو', 'خاله', 'عمه', 'اقای', 'خانوم'];
      let k = 1;
      if (TITLES.includes(words[0]) && words.length > 1) k = 2;
      if (['مامان', 'بابا', 'داداش', 'ابجی', 'عزیزم'].includes(words[0]) && ['جون', 'جان', 'بزرگ'].includes(words[1])) k = 2;
      return { to: words.slice(0, k).join(' '), text: words.slice(k).join(' ') };
    }
    return { to: '', text: '' };
  });

  rule('camera', (c) => (/(دوربین|عکس بگیر|عکس بگیرم|فیلم بگیر|ویدیو بگیر)/.test(c.n) && /(باز|بیار|بگیر|بزن|اجرا)/.test(c.n)
    ? { video: /(فیلم|ویدیو)/.test(c.n) }
    : null));

  rule('settings', (c) => {
    const bare = c.n.split(' ').length <= 3;
    if (!bare && !/(باز کن|برو|تنظیمات|روشن|خاموش|فعال|غیر ?فعال|بازش کن)/.test(c.n)) return null;
    const map = [
      [/(وای ?فای|wifi|wi fi)/, 'wifi'],
      [/بلوتوث/, 'bluetooth'],
      [/(حالت هواپیما|حالت پرواز)/, 'airplane'],
      [/(دیتا|اینترنت همراه|داده همراه|سیم ?کارت)/, 'data'],
      [/(لوکیشن|موقعیت مکانی|جی ?پی ?اس|gps)/, 'location'],
      [/(صفحه نمایش|نمایشگر|روشنایی|نور صفحه)/, 'display'],
      [/(تنظیمات صدا|حالت بی ?صدا|زنگ گوشی|صدای زنگ)/, 'sound'],
      [/(ذخیره باتری|حالت ذخیره|مصرف باتری)/, 'battery'],
      [/(حافظه گوشی|فضای ذخیره|حافظه داخلی)/, 'storage'],
      [/(مزاحم نشو|مزاحم نشوید|dnd)/, 'dnd'],
    ];
    for (const [re, page] of map) {
      if (re.test(c.n)) {
        const turn = /(روشن|فعال)/.test(c.n) ? 'on' : /(خاموش|غیر ?فعال)/.test(c.n) ? 'off' : '';
        return { page, turn };
      }
    }
    if (/^(تنظیمات|تنظیمات گوشی)( رو)?( باز کن)?$/.test(c.n) || /تنظیمات گوشی/.test(c.n)) return { page: 'settings', turn: '' };
    return null;
  });

  rule('volume', (c) => {
    if (!/(صدا|ولوم|بلندی|volume)/.test(c.n)) return null;
    if (/(صدای من|صدام|بلند بلند|صدا ?گذاری)/.test(c.n)) return null;
    const stream = /(زنگ|رینگ)/.test(c.n) ? 'ring' : /الارم/.test(c.n) ? 'alarm' : 'music';
    if (/(بی ?صدا|سایلنت|مات|قطع صدا|صدا رو قطع)/.test(c.n)) return { action: 'mute', stream: stream === 'music' ? 'ring' : stream };
    const pct = c.d.match(/(\d{1,3}) ?(درصد|%)?/);
    if (/(درصد|حداکثر|فول|ماکس|حداقل)/.test(c.n)) {
      if (/(حداکثر|فول|ماکس)/.test(c.n)) return { action: 'set', percent: 100, stream };
      if (/حداقل/.test(c.n)) return { action: 'set', percent: 10, stream };
      if (pct) return { action: 'set', percent: Math.min(100, +pct[1]), stream };
    }
    if (pct && /(کن|بذار|بزار|تنظیم)/.test(c.n)) return { action: 'set', percent: Math.min(100, +pct[1]), stream };
    if (/(زیاد|بیشتر|بلند|بالا|افزایش)/.test(c.n)) return { action: 'up', stream };
    if (/(کم|کمتر|اروم|یواش|پایین|کاهش)/.test(c.n)) return { action: 'down', stream };
    return null;
  });

  rule('media', (c) => {
    const musicy = /(اهنگ|موزیک|موسیقی|پلی ?لیست|پخش|music|song)/.test(c.n);
    const alone = /^(بعدی|قبلی|next|previous|مکث|پاز|pause|play)$/.test(c.n);
    if (!musicy && !alone) return null;
    if (/(بعدی|next|رد کن|عوض کن)/.test(c.n)) return { key: 'next' };
    if (/(قبلی|previous|برگردون)/.test(c.n)) return { key: 'previous' };
    if (/(مکث|پاز|pause|متوقف|وایسا|ساکت|قطع کن|استپ)/.test(c.n)) return { key: 'pause' };
    if (/(پخش کن|ادامه|play|پلی|شروع کن)/.test(c.n)) return { key: 'play' };
    return null;
  });

  rule('time', (c) => (/(ساعت چند|ساعت چنده|چه ساعتی|الان ساعت|time)/.test(c.n) && !/\d/.test(c.d) ? {} : null));
  rule('date', (c) => (/(امروز چندمه|چندم ماهه|تاریخ|امروز چه روز|چه روزی|امروز چندم)/.test(c.n) ? {} : null));
  rule('battery', (c) => (/(باتری|شارژ)/.test(c.n) && /(چنده|چقدر|چند|مونده|درصد|وضعیت|چطوره)/.test(c.n) ? {} : null));
  rule('weather', (c) => {
    if (!/(هوا|دما|بارون|برف|افتابی|سرده|گرمه)/.test(c.n)) return null;
    if (!/(چطور|چنده|چجور|چه جور|چقدر|میبار|می بار|بارون میاد|برف میاد|^هوای)/.test(c.n)) return null;
    const m = c.n.match(/هوای\s+([^ ]+(?: [^ ]+)?)/);
    let city = m ? removeWords(m[1], ['امروز', 'فردا', 'الان', 'چطوره', 'چجوره', 'چنده']) : '';
    return { city: city.trim(), tomorrow: /فردا/.test(c.n) };
  });

  rule('identity', (c) => {
    let m = c.n.match(/(?:اسم من|اسمم|اسم ?م) (.+?)(?: هست| هستش| است| ه)?$/);
    if (m && !/(چیه|چی|چیست)/.test(c.n)) return { kind: 'user', name: removeWords(m[1], ['رو', 'هست', 'هستش', 'است']).trim() };
    m = c.n.match(/(?:منو|من رو|منو) (.+?) صدا کن/);
    if (m) return { kind: 'user', name: m[1].trim() };
    m = c.n.match(/(?:اسمت رو|اسمتو|اسم تو رو|نامت رو) (?:بذار|بزار|بکن|کن|بگذار) (.+)$/);
    if (m) return { kind: 'ai', name: m[1].trim() };
    m = c.n.match(/(?:از حالا|از این به بعد) (?:اسمت|اسم تو) (.+?)(?: باشه| هست)?$/);
    if (m) return { kind: 'ai', name: m[1].trim() };
    return null;
  });

  rule('remember', (c) => {
    const m = c.n.match(/^(?:یادت باشه|یادت نره|به خاطر بسپار|فراموش نکن|بدون که|بدان که)\s*(?:که)?\s*(.+)$/);
    return m ? { text: m[1].trim() } : null;
  });

  rule('forget', (c) => (/(همه چی رو فراموش کن|حافظه ات رو پاک کن|حافظه رو پاک کن)/.test(c.n) ? {} : null));

  rule('note', (c) => {
    if (/(یادداشت ?(?:هام|های من|ها)? رو بخون|یادداشت ?هام|لیست یادداشت|یادداشت ها)/.test(c.n) && !/(کن|بنویس)$/.test(c.n)) return { op: 'list' };
    const m = c.n.match(/^(?:یه |یک )?(?:یادداشت(?: جدید)?(?: کن| بنویس| بذار| بزار)?|یادداشت بردار)\s*(?:که)?\s*(.*)$/);
    if (m) return { op: 'add', text: m[1].trim() };
    const m2 = c.n.match(/^(?:بنویس|ذخیره کن)\s+(?:که\s+)?(.+)$/);
    if (m2) return { op: 'add', text: m2[1].trim() };
    return null;
  });

  rule('task', (c) => {
    let m = c.n.match(/(?:به کارهام اضافه کن|تو لیست کارهام بذار|به لیست کارها اضافه کن|کار جدید|تسک جدید|به کارام اضافه کن)\s*(.*)$/);
    if (m && m[1]) return { op: 'add', text: m[1].trim() };
    m = c.n.match(/^(.+?) (?:رو )?(?:به کارهام اضافه کن|تو کارهام بذار|به لیست کارها اضافه کن)$/);
    if (m) return { op: 'add', text: m[1].trim() };
    if (/(کارهام|کارام|لیست کارها|کارهای امروز|تسک ها|امروز چیکار دارم|چه کارهایی دارم)/.test(c.n)) return { op: 'list' };
    m = c.d.match(/(?:کار|تسک)? ?(?:شماره )?(\d+) (?:رو )?(?:انجام شد|تمام شد|تیک بزن|انجام دادم|تموم شد)/);
    if (m) return { op: 'done', n: +m[1] };
    return null;
  });

  rule('system', (c) => {
    const t = c.n;
    if (/^(برگرد|برگرد عقب|بک|بک بزن|برو عقب|برگرد به عقب)$/.test(t)) return { action: 'back' };
    if (/(برو (?:به )?(?:صفحه اصلی|خونه|هوم)|صفحه اصلی|هوم بزن|برو خونه)/.test(t) && !/تنظیمات/.test(t)) return { action: 'home' };
    if (/(برنامه ?های اخیر|اپ ?های اخیر|اخیرا|ریسنت)/.test(t)) return { action: 'recents' };
    if (/(اعلان ?ها رو باز|نوتیفیکیشن ?ها رو باز|پرده اعلان|اعلان ها رو بیار|نوتیفیکیشن ها رو بیار|نوتیف رو بیار پایین)/.test(t)) return { action: 'notifications' };
    if (/(تنظیمات سریع|پنل سریع)/.test(t)) return { action: 'quick_settings' };
    if (/(قفل کن|گوشی رو قفل|صفحه رو قفل|قفل صفحه)/.test(t)) return { action: 'lock' };
    if (/(اسکرین ?شات|عکس از صفحه|اسکرین شات)/.test(t)) return { action: 'screenshot' };
    return null;
  });

  rule('screen', (c) => {
    const t = c.n;
    if (/(صفحه رو بخون|روی صفحه چی|تو صفحه چی|چی تو صفحه|صفحه چی نوشته|صفحه رو بخوان|روی صفحه چیه)/.test(t)) return { op: 'read' };
    let m = t.match(/^(?:اسکرول کن|برو|بیا|برگرد) ?(پایین|بالا)$/) || t.match(/^اسکرول (پایین|بالا)( کن)?$/) || t.match(/^(پایین|بالا) ?(برو|بیا|اسکرول کن)$/);
    if (m) return { op: 'scroll', dir: m[1] === 'بالا' ? 'up' : 'down' };
    m = t.match(/^(?:روی|رو) (.+?) (?:بزن|کلیک کن|کلیک|لمس کن|بزنی)$/) || t.match(/^(?:کلیک کن|لمس کن|بزن) (?:روی|رو) (.+)$/) || t.match(/^(.+?) رو (?:لمس کن|کلیک کن)$/);
    if (m) return { op: 'click', text: m[1].trim() };
    m = t.match(/^تایپ کن (.+)$/);
    if (m) return { op: 'type', text: m[1].trim() };
    return null;
  });

  rule('notifications', (c) => (/(نوتیفیکیشن|اعلان|پیام ?های جدید|پیام جدید|چه پیامی|چی اومده|پیام ?هام)/.test(c.n) && /(بخون|چیه|دارم|هست|بگو|چی|خوندن|خلاصه|اومده|اومد|رسیده|رسید|اومدن)/.test(c.n) ? {} : null));

  rule('search', (c) => {
    let m = c.n.match(/^(?:تو گوگل |توی گوگل )?(?:(.+?) )?(?:رو )?(?:سرچ کن|جستجو کن|گوگل کن|جست و جو کن)(?: (.+))?$/);
    if (m && (m[1] || m[2])) return { q: (m[1] || m[2]).replace(/^(تو گوگل|توی گوگل|درباره|در مورد|دربارهٔ)\s+/, '').trim() };
    m = c.n.match(/^(?:سرچ|جستجو) (.+)$/);
    if (m) return { q: m[1].trim() };
    return null;
  });

  rule('maps', (c) => {
    let m = c.n.match(/(?:مسیر(?:یابی)?(?: تا| به)?|راه(?: رو)? (?:تا|به)|نقشه|برو به|ببرم به) (.+)$/);
    if (m && !/(برو به (?:صفحه|خونه|هوم))/.test(c.n)) return { q: m[1].trim() };
    m = c.n.match(/^(.+?) کجاست$/);
    if (m) return { q: m[1].trim() };
    m = c.n.match(/(?:نزدیک ?ترین|نزدیکترین) (.+)$/);
    if (m) return { q: m[1].trim() };
    return null;
  });

  rule('income', (c) => {
    const t = c.n;
    let m = c.d.match(/(?:درامد|فروش|پول|کار)(?: امروز| دیروز)?(?: رو)? ثبت کن[^0-9]*(\d+)(?: (هزار|میلیون))?/) ||
      c.d.match(/ثبت (?:درامد|فروش)[^0-9]*(\d+)(?: (هزار|میلیون))?/) ||
      c.d.match(/(\d[\d ]*)(?: (هزار|میلیون))? ?(?:تومان|تومن)? (?:درامد|پول|فروش) (?:داشتم|گرفتم|دراوردم)/);
    if (m) {
      let amt = parseInt(m[1], 10);
      if (m[2] === 'هزار') amt *= 1000;
      if (m[2] === 'میلیون') amt *= 1000000;
      return { op: 'log', amount: amt };
    }
    if (/(ماموریت|ماموریت امروز|کار امروز برای درامد|قدم بعدی درامد)/.test(t)) return { op: 'mission' };
    if (/(درامد ?زایی|کسب ?درامد|پول ?(?:در|در ?)بیار|چطور پول|چجوری پول|ایده ?(?:ی)? ?(?:کسب|درامد)|راه ?های درامد|پول ?ساز)/.test(t)) return { op: 'ideas' };
    if (/(درامد(?:ام| من| هام)?|گزارش درامد|درامد این ماه)/.test(t) && /(چقدر|چنده|گزارش|وضعیت|چطور)/.test(t)) return { op: 'report' };
    return null;
  });

  rule('help', (c) => (/(چیکار میتونی|چه کارهایی|قابلیت|کمک|راهنما|چی بلدی|چه کاری از دستت)/.test(c.n) && c.n.split(' ').length <= 6 ? {} : null));

  rule('upgrade', (c) => {
    const t = c.n;
    if (/(خودت|خودتو|مغزت|مغزتو|هوشت|هوشتو|مغز)/.test(t) && /(باهوش ?تر|هوشمند ?تر|قوی ?تر|ارتقا|اپگرید|اپدیت|تقویت|بهتر کن|هوشمند کن|باهوش کن)/.test(t)) return { op: 'start' };
    if (/^(باهوش ?تر شو|هوشمند ?تر شو|ارتقا بده|اپگرید کن|ارتقا)$/.test(t)) return { op: 'start' };
    if (/(وضعیت مغز|مغزت چطوره|مغز افلاین|مغز انلاین)/.test(t)) return { op: 'status' };
    return null;
  });

  rule('teach', (c) => {
    const m = c.n.match(/^(?:وقتی|هر ?وقت|اگه|اگر) (?:من )?(?:گفتم|میگم|می گم|بگم|بگویم) (.+?) (?:یعنی|معنیش) (.+)$/);
    return m ? { phrase: m[1].trim(), cmd: m[2].trim() } : null;
  });

  rule('wrong', (c) => (/^(اشتباه بود|اشتباه|غلط بود|نه این نبود|نه اینو نخواستم|اینو یاد نگیر|یادش رو پاک کن|فراموشش کن)$/.test(c.n) ? {} : null));

  rule('reply', (c) => {
    let m = c.n.match(/^(?:به )?(?:پیام )?(.+?) جواب بده(?: که| و بگو| بگو)? (.+)$/);
    if (!m) m = c.n.match(/^جواب (.+?) (?:رو )?(?:بده|بنویس|بگو)(?: که)? (.+)$/);
    if (!m) m = c.n.match(/^در جواب (.+?) (?:بنویس|بگو)(?: که)? (.+)$/);
    if (!m) return null;
    const to = m[1].replace(/^(پیام|پیامک)\s+/, '').trim();
    if (!to || to.split(' ').length > 3) return null;
    return { to, text: m[2].trim() };
  });

  rule('wake', (c) => {
    const t = c.n;
    if (/(گوش نده|دیگه گوش نکن|گوش به زنگ نباش|همیشه گوش نکن|بیدارباش (?:رو )?(?:خاموش|غیر ?فعال)|هی [ا-ی]+ (?:رو )?(?:خاموش|غیر ?فعال))/.test(t)) return { on: false };
    if (/(همیشه گوش|گوش به زنگ باش|همیشه بیدار باش|بیدارباش (?:رو )?(?:روشن|فعال)|هی [ا-ی]+ (?:رو )?(?:روشن|فعال))/.test(t)) return { on: true };
    return null;
  });

  rule('voiceinstall', (c) => {
    const t = c.n;
    if (/(صدای فارسی|صدای افلاین|صدات|با صدا حرف)/.test(t) && /(نصب|درست کن|فعال کن|اضافه کن|بذار|بزار|ست کن)/.test(t)) return {};
    if (/چرا (?:حرف نمی ?زنی|صدا نداری|ساکتی|صدات در نمیاد|صدات نمیاد)/.test(t)) return {};
    return null;
  });

  rule('bye', (c) => (/^(خداحافظ|خدانگهدار|خدا نگهدار|فعلا|فعلا خداحافظ|بای|بای بای|تمامه|همین بود|دیگه کاری نیست|کاری ندارم|قطع کن|برو استراحت کن|ممنون همین|ممنونم همین|مرسی همین|خداحافظ جکسی)$/.test(c.n) ? {} : null));

  rule('listen', (c) => (/^(گوش بده|گوش کن|بشنو|بیا حرف بزنیم|حرف بزنیم|صحبت کنیم|باهام حرف بزن|باهام صحبت کن)$/.test(c.n) ? {} : null));

  rule('meant', (c) => {
    const m = c.n.match(/^منظورم (.+?) بود$/);
    return m ? { text: m[1].trim() } : null;
  });

  rule('qa', (c) => {
    const m = c.n.match(/^وقتی (?:ازت )?(?:پرسیدم|بپرسم|میپرسم|می پرسم|سوال کردم) (.+?) (?:بگو|جواب بده|جواب بدی) (.+)$/);
    return m ? { q: m[1].trim(), a: m[2].trim() } : null;
  });

  rule('calc', (c) => {
    const raw = J.enDigits(String(c.raw || ''));
    const t = c.d;
    if (!/\d/.test(raw + t)) return null;
    const asks = /(چنده|چقدره|چند میشه|چند می شه|حساب کن|میشه|می شه|=)/.test(c.n + ' ' + raw);
    let m = t.match(/(\d+(?:\.\d+)?) درصد (?:از )?(\d+(?:\.\d+)?)/);
    if (m && asks) return { expr: m[1] + '٪ از ' + m[2], value: (+m[1]) * (+m[2]) / 100 };
    m = raw.match(/(\d+(?:\.\d+)?)\s*([+\-×*\/÷xX])\s*(\d+(?:\.\d+)?)/);
    let a, op, b;
    if (m) { a = +m[1]; op = m[2]; b = +m[3]; }
    else {
      m = t.match(/(\d+(?:\.\d+)?) (جمع|به علاوه|بعلاوه|منهای|ضرب در|ضربدر|ضرب|تقسیم بر|تقسیم|در) (\d+(?:\.\d+)?)/);
      if (!m || !asks) return null;
      a = +m[1]; b = +m[3];
      op = ({ 'جمع': '+', 'به علاوه': '+', 'بعلاوه': '+', 'منهای': '-', 'ضرب در': '*', 'ضربدر': '*', 'ضرب': '*', 'در': '*', 'تقسیم بر': '/', 'تقسیم': '/' })[m[2]];
    }
    if (!asks && !/^[\d\s.+\-×*\/÷xX]+$/.test(raw.trim())) return null;
    let v;
    if (op === '+') v = a + b; else if (op === '-') v = a - b; else if (op === '/' || op === '÷') v = b === 0 ? null : a / b; else v = a * b;
    if (v === null || !isFinite(v)) return { expr: a + ' ' + op + ' ' + b, value: null };
    return { expr: a + ' ' + (op === '*' || op === 'x' || op === 'X' ? '×' : op) + ' ' + b, value: Math.round(v * 1e6) / 1e6 };
  });

  rule('dice', (c) => {
    const t = c.n;
    if (/(تاس بنداز|تاس بریز|تاس بنداز)/.test(t)) return { kind: 'dice' };
    if (/(سکه بنداز|شیر یا خط|سکه بنداز)/.test(t)) return { kind: 'coin' };
    const m = c.d.match(/عدد (?:تصادفی )?بین (\d+) تا (\d+)/);
    if (m) return { kind: 'range', lo: +m[1], hi: +m[2] };
    return null;
  });

  rule('diag', (c) => (/^(گزارش وضعیت|عیب یابی|وضعیت برنامه|مشکل یابی|گزارش مشکل|گزارش عیب یابی)$/.test(c.n) ? {} : null));

  rule('operate', (c) => {
    const m = c.n.match(/^(?:اپراتور|خودت انجام بده|برام انجام بده|روی گوشی انجام بده|خودت برام انجام بده)\s*(?:که)?\s*(.+)$/);
    return m ? { goal: m[1].trim() } : null;
  });

  rule('open_app', (c) => {
    const m = c.n.match(/^(?:برنامه |اپ |اپلیکیشن )?(.+?)(?: رو| را)? (?:باز کن|بازش کن|اجرا کن|بیار|رو باز کن)$/) ||
      c.n.match(/^(?:برو (?:تو|توی|به)|باز کن|اجرا کن|وارد) (?:برنامه |اپ )?(.+?)(?: شو)?$/);
    if (!m) return null;
    let name = removeWords(m[1], ['برنامه', 'اپ', 'اپلیکیشن', 'رو', 'را', 'لطفا']);
    if (!name || name.split(' ').length > 3) return null;
    return { app: name };
  });

  // ---- small talk -----------------------------------------------------------
  rule('talk', (c) => {
    const t = c.n;
    if (/^(سلام|درود|های|هلو|وقت بخیر|سلام (?:جکسی|دستیار)|صبح بخیر|ظهر بخیر|عصر بخیر|شب بخیر|روز بخیر|شبت بخیر)$/.test(t)) {
      if (/شب بخیر|شبت بخیر/.test(t)) return { kind: 'goodnight' };
      return { kind: 'greet' };
    }
    if (/(حالت چطوره|چطوری|خوبی|چه خبر|چخبر|احوالت|حالت خوبه|وضعت چطوره)/.test(t)) return { kind: 'howru' };
    if (/(اسمت چیه|اسمت چی|کی هستی|تو کی|خودتو معرفی|خودت رو معرفی|معرفی کن)/.test(t)) return { kind: 'who' };
    if (/(ممنون|مرسی|دمت گرم|دست مریزاد|تشکر|قربونت|مچکر)/.test(t)) return { kind: 'thanks' };
    if (/(جوک|لطیفه|بخندون|بامزه ?ای بگو|یه چیز خنده دار)/.test(t)) return { kind: 'joke' };
    if (/(تیکه بنداز|دستم بنداز|منو دست بنداز|روستم کن|روست کن|مسخره ?ام کن|بهم متلک بنداز)/.test(t)) return { kind: 'roast' };
    if (/(ازم تعریف کن|تشویقم کن|بهم انرژی بده|انگیزه بده|روحیه بده)/.test(t)) return { kind: 'cheer' };
    if (/(خسته ?ام|خسته م|ناراحتم|حوصله ندارم|بی ?حوصله|دلم گرفته|غمگینم|استرس دارم|حالم بده|حالم خوب نیست|افسرده|تنهام)/.test(t)) return { kind: 'support' };
    if (/(دوستم میشی|دوست منی|رفیقمی|رفیق میشی|دوستم داری|منو دوست داری)/.test(t)) return { kind: 'friend' };
    if (/(بیداری|اونجایی|اینجایی|هستی|صدام رو میشنوی|صدامو داری|میشنوی)/.test(t) && t.split(' ').length <= 4) return { kind: 'present' };
    if (/(برنامه امروز|برنامه ام|خلاصه امروز|صبح بخیر جکسی|گزارش روز|بریف)/.test(t)) return { kind: 'brief' };
    return null;
  });

  // these must be checked before everything else ("وقتی گفتم ... یعنی ماموریت" is a teaching sentence, not a mission request)
  const FIRST = ['talk_crisis', 'stop', 'teach', 'qa', 'meant', 'upgrade', 'wrong', 'reply', 'wake', 'voiceinstall'];
  const firstRules = FIRST.map((id) => RULES.find((r) => r.id === id)).filter(Boolean);
  const otherRules = RULES.filter((r) => FIRST.indexOf(r.id) < 0);
  RULES.splice(0, RULES.length, ...firstRules, ...otherRules);

  // ------------------------------------------------------------------ fixing speech-recognition slips
  const LEX = ['زنگ', 'بزن', 'بزنم', 'تماس', 'بگیر', 'تلفن', 'پیام', 'پیامک', 'بفرست', 'بنویس', 'جواب', 'بده', 'چراغ', 'قوه', 'روشن', 'خاموش',
    'الارم', 'بیدارم', 'بیدار', 'تایمر', 'دقیقه', 'ساعت', 'ثانیه', 'یادم', 'بنداز', 'یادآوری', 'فردا', 'امروز', 'باز', 'بازش', 'اجرا', 'برنامه',
    'صدا', 'زیاد', 'بیشتر', 'کمتر', 'اهنگ', 'موزیک', 'بعدی', 'قبلی', 'پخش', 'مکث', 'هوا', 'باتری', 'شارژ', 'اعلان', 'نوتیفیکیشن', 'برگرد',
    'خونه', 'صفحه', 'اسکرین', 'قفل', 'بلوتوث', 'هواپیما', 'دوربین', 'عکس', 'سرچ', 'جستجو', 'مسیر', 'نقشه', 'یادداشت', 'یادت', 'کارهام',
    'اضافه', 'سلام', 'خداحافظ', 'ممنون', 'جوک', 'ماموریت', 'درامد', 'ثبت', 'بگو', 'بخون', 'جدید', 'خودت', 'باهوش', 'هوشمند', 'ارتقا',
    'گوش', 'بده', 'کن', 'نصب', 'فارسی', 'تنظیمات', 'پایین', 'بالا', 'اسکرول', 'کلیک', 'تایپ'];
  const LEXSET = new Set(LEX);
  const PH = (w) => w.replace(/[ثصس]/g, 'س').replace(/[ذضظزر]/g, 'ز').replace(/[طت]/g, 'ت').replace(/[حه]/g, 'ه').replace(/[قغ]/g, 'ق').replace(/[عائ]/g, 'ا');
  const LEXPH = LEX.map((w) => PH(w));
  function levS(a, b) {
    const m = a.length; const n = b.length;
    if (!m) return n; if (!n) return m;
    let prev = []; let cur = [];
    for (let j = 0; j <= n; j++) prev[j] = j;
    for (let i = 1; i <= m; i++) {
      cur = [i];
      for (let j = 1; j <= n; j++) cur[j] = Math.min(cur[j - 1] + 1, prev[j] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[n];
  }
  /** swaps words the recognizer probably misheard (e.g. رنگ -> زنگ) for the closest command word */
  function correct(n) {
    let changed = false;
    const out = n.split(' ').map((t) => {
      if (t.length < 3 || LEXSET.has(t) || /[0-9a-z]/.test(t)) return t;
      const pt = PH(t);
      let best = -1; let bestD = 99; let tie = false;
      for (let i = 0; i < LEX.length; i++) {
        if (Math.abs(LEX[i].length - t.length) > 1) continue;
        const d = levS(pt, LEXPH[i]);
        if (d < bestD) { bestD = d; best = i; tie = false; } else if (d === bestD && LEXPH[i] !== LEXPH[best]) tie = true;
      }
      const limit = t.length >= 8 ? 2 : t.length >= 5 ? 1 : 0;
      if (best >= 0 && !tie && bestD <= limit) { changed = true; return LEX[best]; }
      return t;
    });
    return changed ? out.join(' ') : n;
  }

  // ------------------------------------------------------------------ public api
  function runRules(c, toks) {
    for (const r of RULES) {
      let res = null;
      try { res = r.fn(c); } catch (e) { res = null; }
      if (res) {
        for (const k of ['text', 'name', 'q', 'to', 'app', 'phrase', 'cmd', 'goal', 'a']) {
          if (typeof res[k] === 'string' && res[k]) res[k] = J.restore(toks, res[k]);
        }
        return { intent: r.id, args: res, text: c.n };
      }
    }
    return null;
  }

  function match(text, env) {
    env = env || {};
    const now = env.now || new Date();
    const toks = J.tokenize(text);
    let n = J.tokNorm(toks);
    if (!n) return null;
    n = protectWeekdays(cleanEdges(n, env));
    const c = { n, d: J.wordsToDigits(n), raw: text, now, env };
    const first = runRules(c, toks);
    if (first) return first;
    const n2 = correct(n);
    if (n2 !== n) {
      const c2 = { n: n2, d: J.wordsToDigits(n2), raw: text, now, env };
      return runRules(c2, toks);
    }
    return null;
  }

  const yes = /^(بله|اره|اره|اوهوم|باشه|باش|بزن|بفرست|انجام بده|تایید|اوکی|اکی|ok|okay|حتما|حتماً|درسته|بکن|بکنش|اره بزن|بله بزن|بفرستش|بزنش)$/;
  const no = /^(نه|نکن|نه نکن|بیخیال|لغو|کنسل|نخواستم|نمیخوام|نمی خوام|منصرف شدم|بیخیالش|ولش کن|نه ممنون)$/;
  function yesNo(text) {
    const n = N(text);
    if (yes.test(n)) return 'yes';
    if (no.test(n)) return 'no';
    return '';
  }

  J.nlu = { match, yesNo, parseClock, parseDuration, parseWhen, protectWeekdays, stripTimePhrases };
})();
