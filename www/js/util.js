/* Jexi - shared helpers: Persian text normalisation, fuzzy matching, number words */
(function () {
  'use strict';
  const J = (window.J = window.J || {});

  const FA = '۰۱۲۳۴۵۶۷۸۹';
  const AR = '٠١٢٣٤٥٦٧٨٩';
  J.enDigits = (s) => String(s).replace(/[۰-۹]/g, (d) => FA.indexOf(d)).replace(/[٠-٩]/g, (d) => AR.indexOf(d));
  J.faDigits = (s) => String(s).replace(/[0-9]/g, (d) => FA[+d]);
  J.fmtNum = (n) => J.faDigits(String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '٬'));

  /** Normalise Persian/Arabic text for matching (digits -> latin, unify letters, strip punctuation). */
  J.norm = function (s) {
    s = J.enDigits(String(s == null ? '' : s));
    s = s
      .replace(/[يى]/g, 'ی')
      .replace(/ك/g, 'ک')
      .replace(/[ةۀ]/g, 'ه')
      .replace(/[أإٱآ]/g, 'ا')
      .replace(/ؤ/g, 'و')
      .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
      .replace(/[\u200c\u200d\u200e\u200f]/g, ' ')
      .toLowerCase();
    s = s.replace(/[^a-z0-9\u0621-\u064a\u067e\u0686\u0698\u06a9\u06af\u06cc: ]/g, ' ');
    return s.replace(/\s+/g, ' ').trim();
  };

  J.dice = function (a, b) {
    if (a === b) return 1;
    if (a.length < 2 || b.length < 2) return 0;
    const grams = (s) => {
      const m = new Map();
      for (let i = 0; i < s.length - 1; i++) {
        const g = s.substr(i, 2);
        m.set(g, (m.get(g) || 0) + 1);
      }
      return m;
    };
    const A = grams(a);
    const B = grams(b);
    let inter = 0;
    A.forEach((v, k) => {
      if (B.has(k)) inter += Math.min(v, B.get(k));
    });
    return (2 * inter) / (a.length - 1 + b.length - 1);
  };

  /** similarity 0..1 between two normalised strings (query q, target t) */
  J.score = function (q, t) {
    if (!q || !t) return 0;
    if (q === t) return 1;
    const qt = q.split(' ');
    const tt = t.split(' ');
    let cover = 0;
    qt.forEach((w) => {
      if (tt.some((x) => x === w || (w.length > 1 && x.startsWith(w)))) cover++;
    });
    const cov = cover / qt.length;
    if (cov === 1) return 0.85 + 0.1 * Math.min(1, qt.length / tt.length);
    if (t.includes(q) || (q.length > 3 && q.includes(t))) return 0.8;
    return Math.max(cov * 0.7, J.dice(q, t) * 0.9);
  };

  J.rank = function (query, items, getText, min) {
    const q = J.norm(query);
    const out = [];
    for (const it of items) {
      const sc = J.score(q, J.norm(getText(it)));
      if (sc >= (min == null ? 0.55 : min)) out.push({ item: it, score: sc });
    }
    out.sort((x, y) => y.score - x.score);
    return out;
  };

  // ---- Persian number words -> digits ------------------------------------
  const ONES = { 'صفر': 0, 'یک': 1, 'دو': 2, 'سه': 3, 'چهار': 4, 'پنج': 5, 'شش': 6, 'شیش': 6, 'هفت': 7, 'هشت': 8, 'نه': 9, 'ده': 10, 'یازده': 11, 'دوازده': 12, 'سیزده': 13, 'چهارده': 14, 'پانزده': 15, 'شانزده': 16, 'هفده': 17, 'هجده': 18, 'نوزده': 19 };
  const TENS = { 'بیست': 20, 'سی': 30, 'چهل': 40, 'پنجاه': 50, 'شصت': 60, 'هفتاد': 70, 'هشتاد': 80, 'نود': 90 };
  const HUND = { 'صد': 100, 'یکصد': 100, 'دویست': 200, 'سیصد': 300, 'چهارصد': 400, 'پانصد': 500, 'ششصد': 600, 'هفتصد': 700, 'هشتصد': 800, 'نهصد': 900 };
  const UNITS = ['ساعت', 'دقیقه', 'ثانیه', 'درصد', 'روز', 'هفته', 'ماه', 'تومن', 'تومان', 'هزار', 'میلیون'];
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  function numWord(t) {
    if (has(ONES, t)) return ONES[t];
    if (has(TENS, t)) return TENS[t];
    if (has(HUND, t)) return HUND[t];
    return null;
  }
  function canJoin(a, b) {
    if (a >= 100 && a % 100 === 0) return b < 100 && b > 0;
    if (a >= 100) {
      const r = a % 100;
      return r >= 20 && r % 10 === 0 && b > 0 && b < 10;
    }
    return a >= 20 && a % 10 === 0 && b > 0 && b < 10;
  }

  /** "بیست و پنج دقیقه" -> "25 دقیقه"; keeps "هفت و نیم" as "7 و نیم". Input must be normalised. */
  J.wordsToDigits = function (text) {
    const toks = text.split(' ');
    const out = [];
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      const next = toks[i + 1];
      const prev = toks[i - 1];
      if (t === 'یه' && next && UNITS.includes(next)) {
        out.push('1');
        continue;
      }
      let v = numWord(t);
      if (v === null) {
        out.push(t);
        continue;
      }
      if (t === 'نه' && !(prev === 'ساعت' || (next && UNITS.includes(next)))) {
        out.push(t);
        continue;
      }
      let total = v;
      let j = i;
      while (toks[j + 1] === 'و' && toks[j + 2] !== undefined) {
        const nv = numWord(toks[j + 2]);
        if (nv === null || !canJoin(total, nv)) break;
        total += nv;
        j += 2;
      }
      out.push(String(total));
      i = j;
    }
    return out.join(' ');
  };


  // ---- tokenizer that remembers the original spelling (so SMS/notes keep آ, ZWNJ, punctuation) ----
  const DIAC = /[\u064B-\u065F\u0670\u0640]/;
  J.tokenize = function (text) {
    const src = String(text == null ? '' : text);
    const toks = [];
    let cur = '';
    let curN = '';
    const flush = () => {
      if (curN) toks.push({ o: cur, n: curN, sep: '' });
      else if (cur && toks.length) toks[toks.length - 1].o += cur;
      cur = '';
      curN = '';
    };
    for (const ch of src) {
      const nc = J.norm(ch);
      if (nc === '' && !DIAC.test(ch)) {
        flush();
        if (toks.length) toks[toks.length - 1].sep += ch;
      } else {
        cur += ch;
        curN += nc;
      }
    }
    flush();
    return toks;
  };
  J.tokNorm = (toks) => toks.map((t) => t.n).join(' ');

  /** map a slot (normalised text) back to the user's original spelling */
  J.restore = function (toks, slot) {
    if (!slot || !toks || !toks.length) return slot;
    const n = J.tokNorm(toks);
    let idx = -1;
    if (n.endsWith(slot) && (n.length === slot.length || n[n.length - slot.length - 1] === ' ')) idx = n.length - slot.length;
    if (idx < 0) {
      const p = (' ' + n + ' ').indexOf(' ' + slot + ' ');
      if (p < 0) return slot;
      idx = p;
    }
    const a = (n.slice(0, idx).match(/ /g) || []).length;
    const k = slot.split(' ').length;
    let out = '';
    for (let i = a; i < a + k && i < toks.length; i++) {
      out += toks[i].o;
      if (i < a + k - 1) out += toks[i].sep || ' ';
    }
    return out || slot;
  };


  // ---- numbers -> Persian words (so every voice reads them correctly) -----------------------
  const W_ONES = ['صفر', 'یک', 'دو', 'سه', 'چهار', 'پنج', 'شش', 'هفت', 'هشت', 'نه', 'ده', 'یازده', 'دوازده', 'سیزده', 'چهارده', 'پانزده', 'شانزده', 'هفده', 'هجده', 'نوزده'];
  const W_TENS = ['', '', 'بیست', 'سی', 'چهل', 'پنجاه', 'شصت', 'هفتاد', 'هشتاد', 'نود'];
  const W_HUND = ['', 'صد', 'دویست', 'سیصد', 'چهارصد', 'پانصد', 'ششصد', 'هفتصد', 'هشتصد', 'نهصد'];
  function below1000(n) {
    const parts = [];
    const h = Math.floor(n / 100);
    const r = n % 100;
    if (h) parts.push(W_HUND[h]);
    if (r) {
      if (r < 20) parts.push(W_ONES[r]);
      else parts.push(W_TENS[Math.floor(r / 10)] + (r % 10 ? ' و ' + W_ONES[r % 10] : ''));
    }
    return parts.join(' و ');
  }
  J.numWords = function (n) {
    n = Math.floor(Math.abs(Number(n) || 0));
    if (n === 0) return 'صفر';
    const parts = [];
    [[1e9, 'میلیارد'], [1e6, 'میلیون'], [1e3, 'هزار']].forEach(([v, name]) => {
      const q = Math.floor(n / v);
      if (q) { parts.push((q === 1 && v === 1e3 ? '' : below1000(q) + ' ') + name); n %= v; }
    });
    if (n) parts.push(below1000(n));
    return parts.join(' و ').replace(/\s+/g, ' ').trim();
  };
  /** make text easy for a speech engine: digits -> words, times, percents, phone numbers */
  J.speechText = function (text) {
    let t = J.enDigits(String(text));
    t = t.replace(/(\d{1,3})[٬,](?=\d{3}\b)/g, '$1');
    t = t.replace(/(ساعت\s+)?\b(\d{1,2}):(\d{2})\b/g, (m, pre, h, mi) => 'ساعت ' + J.numWords(+h) + (+mi ? ' و ' + J.numWords(+mi) + ' دقیقه' : ''));
    t = t.replace(/(\d+(?:[.٫]\d+)?)\s*[%٪]/g, (m, x) => x + ' درصد');
    t = t.replace(/(\d+)[.٫](\d+)/g, (m, a, b) => J.numWords(+a) + ' ممیز ' + J.numWords(+b));
    t = t.replace(/\+?\d{7,}/g, (m) => m.replace(/\D/g, '').split('').map((d) => W_ONES[+d]).join(' '));
    t = t.replace(/\d{1,12}/g, (m) => J.numWords(+m));
    return t;
  };

  // ---- misc ----------------------------------------------------------------
  J.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  J.pick = (a) => a[Math.floor(Math.random() * a.length)];
  J.uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  J.stripEmoji = (s) => String(s).replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, '').replace(/\s+/g, ' ').trim();
  J.esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  J.fmtDateFa = (d) => {
    try { return new Intl.DateTimeFormat('fa-IR-u-ca-persian', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(d); } catch (e) { return d.toLocaleDateString(); }
  };
  J.fmtTimeFa = (d) => {
    try { return new Intl.DateTimeFormat('fa-IR', { hour: '2-digit', minute: '2-digit', hour12: false }).format(d); } catch (e) { return d.toTimeString().slice(0, 5); }
  };
  J.dayKey = (d) => { d = d || new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
})();
