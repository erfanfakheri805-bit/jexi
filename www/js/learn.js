/* Jexi - learns from you: custom phrases ("when I say X, do Y") and commands the brain solved once */
(function () {
  'use strict';
  const J = window.J;
  const key = (t) => J.norm(t);
  const L = { last: null };

  L.alias = function (text) {
    const k = key(text);
    const a = J.S.aliases.find((x) => x.k === k);
    if (a) { L.last = { type: 'alias', k }; return a.cmd; }
    return null;
  };

  L.addAlias = function (phrase, cmd) {
    const k = key(phrase);
    if (!k || !cmd) return false;
    J.S.aliases = J.S.aliases.filter((x) => x.k !== k);
    J.S.aliases.push({ k, cmd: String(cmd).trim(), t: Date.now() });
    if (J.S.aliases.length > 80) J.S.aliases.shift();
    J.save();
    return true;
  };

  /** a command the brain solved earlier (same sentence, or an almost identical one) */
  L.find = function (text) {
    const k = key(text);
    if (!k || k.length < 4) return null;
    let best = null;
    let bestScore = 0;
    for (const e of J.S.learned) {
      const sc = e.k === k ? 1 : (k.length > 8 ? J.dice(k, e.k) : 0);
      if (sc > bestScore) { best = e; bestScore = sc; }
    }
    if (best && bestScore >= 0.93) { L.last = { type: 'learned', k: best.k }; return best; }
    return null;
  };

  L.hit = function (e) { e.n = (e.n || 0) + 1; J.save(); };

  L.add = function (text, actions) {
    const k = key(text);
    if (!k || k.split(' ').length > 10 || !actions || !actions.length) return false;
    const exists = J.S.learned.some((e) => e.k === k);
    if (exists) return false;
    J.S.learned.push({ k, a: actions.slice(0, 4), n: 0, t: Date.now() });
    if (J.S.learned.length > 150) J.S.learned.shift();
    L.last = { type: 'learned', k };
    J.save();
    return true;
  };

  L.forgetLast = function () {
    const l = L.last;
    if (!l) return false;
    const before = J.S.aliases.length + J.S.learned.length + J.S.qa.length;
    if (l.type === 'alias') J.S.aliases = J.S.aliases.filter((x) => x.k !== l.k);
    else if (l.type === 'qa') J.S.qa = J.S.qa.filter((x) => x.k !== l.k);
    else J.S.learned = J.S.learned.filter((x) => x.k !== l.k);
    L.last = null;
    J.save();
    return before !== J.S.aliases.length + J.S.learned.length + J.S.qa.length;
  };

  // contact nicknames learned from your choices ("پیلم" -> the contact you picked once)
  L.nick = function (q) { return J.S.nicks[key(q)] || null; };
  L.addNick = function (q, name, number) {
    const k = key(q);
    if (!k || !number) return;
    J.S.nicks[k] = { name: name || '', number };
    const keys = Object.keys(J.S.nicks);
    if (keys.length > 200) delete J.S.nicks[keys[0]];
    J.save();
  };

  // custom answers: "وقتی پرسیدم X بگو Y"
  L.addQA = function (q, a) {
    const k = key(q);
    if (!k || !a) return false;
    J.S.qa = J.S.qa.filter((x) => x.k !== k);
    J.S.qa.push({ k, a: String(a).trim(), t: Date.now() });
    if (J.S.qa.length > 120) J.S.qa.shift();
    J.save();
    return true;
  };
  L.qa = function (text) {
    const k = key(text);
    if (!k) return null;
    let best = null;
    let bs = 0;
    for (const e of J.S.qa) {
      const sc = e.k === k ? 1 : (k.length > 6 ? J.dice(k, e.k) : 0);
      if (sc > bs) { best = e; bs = sc; }
    }
    if (best && bs >= 0.9) { L.last = { type: 'qa', k: best.k }; return best; }
    return null;
  };

  J.learn = L;
})();
