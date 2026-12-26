/* Jexi - Persian <-> English name matching ("پیلم" finds the contact saved as "Pilm") */
(function () {
  'use strict';
  const J = window.J;
  const FA_RE = /[\u0600-\u06FF]/;
  const isFa = (s) => FA_RE.test(s);

  // consonant skeleton: vowels (ا و ی ع ئ) are dropped because Persian script does not write short vowels
  const FA_MAP = { 'ا': '', 'آ': '', 'ع': '', 'ئ': '', 'ء': '', 'و': '', 'ی': '', 'ي': '', 'ى': '',
    'ب': 'b', 'پ': 'p', 'ت': 't', 'ط': 't', 'ث': 's', 'س': 's', 'ص': 's', 'ج': 'j', 'ژ': 'j', 'چ': 'C', 'ح': 'h', 'ه': 'h', 'خ': 'x',
    'د': 'd', 'ذ': 'z', 'ز': 'z', 'ض': 'z', 'ظ': 'z', 'ر': 'r', 'ش': 'S', 'غ': 'q', 'ق': 'q', 'ف': 'f', 'ک': 'k', 'ك': 'k', 'گ': 'g',
    'ل': 'l', 'م': 'm', 'ن': 'n' };

  function skelFa(w) {
    let o = '';
    for (const ch of w) { const m = FA_MAP[ch]; if (m !== undefined) o += m; }
    return o.replace(/(.)\1+/g, '$1').replace(/h$/, '');
  }
  function skelLa(w) {
    let s = w.toLowerCase().replace(/[^a-z]/g, '');
    s = s.replace(/kh/g, 'x').replace(/gh/g, 'q').replace(/sh/g, 'S').replace(/ch/g, 'C').replace(/zh/g, 'j').replace(/ph/g, 'f').replace(/th/g, 't');
    s = s.replace(/c/g, 'k').replace(/[aeiouyvw]/g, '');
    return s.replace(/(.)\1+/g, '$1').replace(/h$/, '');
  }
  const skeleton = (s) => String(s).split(/[\s\u200c]+/).filter(Boolean).map((w) => (isFa(w) ? skelFa(w) : skelLa(w))).filter(Boolean);

  function lev(a, b) {
    const m = a.length, n = b.length;
    if (!m) return n;
    if (!n) return m;
    let prev = new Array(n + 1);
    let cur = new Array(n + 1);
    for (let j = 0; j <= n; j++) prev[j] = j;
    for (let i = 1; i <= m; i++) {
      cur[0] = i;
      for (let j = 1; j <= n; j++) cur[j] = Math.min(cur[j - 1] + 1, prev[j] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      const t = prev; prev = cur; cur = t;
    }
    return prev[n];
  }
  J.lev = lev;
  const sim = (a, b) => (a && b ? 1 - lev(a, b) / Math.max(a.length, b.length) : 0);

  /** 0 when both are in the same script (normal matching handles that), else a similarity score */
  J.crossScore = function (q, name) {
    if (isFa(q) === isFa(name)) return 0;
    const qs = skeleton(q).join('');
    const ns = skeleton(name);
    if (!qs || !ns.length) return 0;
    let best = sim(qs, ns.join(''));
    ns.forEach((t) => { best = Math.max(best, sim(qs, t)); });
    if (best < 0.66) return 0;
    const sc = 0.6 + best * 0.35;
    return qs.length < 2 ? Math.min(sc, 0.7) : sc;
  };

  /** like J.rank, but also finds names written in the other script */
  J.rankX = function (query, items, getText, min) {
    const q = J.norm(query);
    const out = [];
    for (const it of items) {
      const text = getText(it);
      const sc = Math.max(J.score(q, J.norm(text)), J.crossScore(query, text));
      if (sc >= (min == null ? 0.55 : min)) out.push({ item: it, score: sc });
    }
    out.sort((x, y) => y.score - x.score);
    return out;
  };
})();
