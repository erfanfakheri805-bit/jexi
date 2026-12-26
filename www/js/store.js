/* Jexi - persistent data (localStorage) + native bridge + http helper */
(function () {
  'use strict';
  const J = window.J;
  const KEY = 'jexi.v1';

  const DEFAULTS = {
    profile: { userName: '', aiName: 'جکسی', tone: 'friend', onboarded: false },
    settings: {
      stt: 'auto', speak: true, handsFree: false, confirm: false,
      provider: 'none', baseUrl: '', apiKey: '', model: '', persistentNotif: false,
      speechRate: 1.0, dailyBrief: false, briefHour: 8, lockScreen: true, callMode: true,
      local: { model: 'q06', state: 'none', ready: false, urlIdx: 0, mobile: false },
      wake: { on: false, variants: [], grammarOn: true }, msgAnnounce: false,
      voiceKit: { state: 'none', version: '' },
    },
    facts: [], history: [], notes: [], tasks: [], reminders: [], aliases: [], learned: [], nicks: {}, qa: [],
    income: { profile: { skills: [], hours: 2, laptop: false, goal: 0 }, progress: {}, log: [], streak: { last: '', count: 0 }, chosen: '', doneToday: '' },
    errors: [], ver: 0,
    stats: { opens: 0, firstOpen: 0, lastOpen: 0 },
  };

  function merge(base, extra) {
    if (Array.isArray(base)) return Array.isArray(extra) ? extra : base;
    if (base && typeof base === 'object') {
      const out = {};
      Object.keys(base).forEach((k) => { out[k] = merge(base[k], extra && extra[k] !== undefined ? extra[k] : undefined); });
      if (extra && typeof extra === 'object') Object.keys(extra).forEach((k) => { if (!(k in out)) out[k] = extra[k]; });
      return out;
    }
    return extra === undefined ? base : extra;
  }

  let data;
  try {
    data = merge(JSON.parse(JSON.stringify(DEFAULTS)), JSON.parse(localStorage.getItem(KEY) || '{}'));
  } catch (e) {
    data = JSON.parse(JSON.stringify(DEFAULTS));
  }
  // one-time upgrades of older saved data
  if ((data.ver || 0) < 2) {
    data.settings.confirm = false; // do the action right away (can be turned back on in settings)
    data.ver = 2;
  }
  let timer = null;
  J.S = data;
  J.save = function () {
    clearTimeout(timer);
    timer = setTimeout(() => {
      try {
        if (data.history.length > 300) data.history = data.history.slice(-300);
        if (data.errors.length > 40) data.errors = data.errors.slice(-40);
        localStorage.setItem(KEY, JSON.stringify(data));
      } catch (e) { /* storage full */ }
    }, 250);
  };
  J.saveNow = function () { clearTimeout(timer); try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) {} };
  J.resetAll = function () { localStorage.removeItem(KEY); location.reload(); };
  J.exportData = () => JSON.stringify(data);
  J.importData = function (text) {
    const obj = JSON.parse(text);
    localStorage.setItem(KEY, JSON.stringify(merge(JSON.parse(JSON.stringify(DEFAULTS)), obj)));
    location.reload();
  };
  J.logErr = function (where, e) {
    try {
      data.errors.push({ t: Date.now(), w: where, m: String((e && e.message) || e) });
      J.save();
    } catch (x) {}
  };

  // ---- native bridge ---------------------------------------------------------
  const plugins = () => (window.Capacitor && window.Capacitor.Plugins) || {};
  J.native = {
    available() { return !!plugins().JexiNative; },
    async call(method, args) {
      const pl = plugins().JexiNative;
      if (!pl) throw new Error('native_unavailable');
      return await pl[method](args || {});
    },
    on(event, cb) {
      const pl = plugins().JexiNative;
      if (pl && pl.addListener) return pl.addListener(event, cb);
      return null;
    },
    ln() { return plugins().LocalNotifications || null; },
    has(name) { return !!plugins()[name]; },
    async callPlug(name, method, args) {
      const pl = plugins()[name];
      if (!pl) throw new Error(name + '_unavailable');
      return await pl[method](args || {});
    },
    hasBrain() { return !!plugins().JexiBrain; },
    async callBrain(method, args) {
      const pl = plugins().JexiBrain;
      if (!pl) throw new Error('brain_unavailable');
      return await pl[method](args || {});
    },
  };

  // ---- http (native, no CORS) ---------------------------------------------------
  J.http = {
    async request(o) {
      const method = o.method || 'GET';
      const headers = o.headers || {};
      const timeout = o.timeout || 60000;
      const cap = plugins().CapacitorHttp;
      if (cap && cap.request) {
        try {
          const req = { url: o.url, method, headers, readTimeout: timeout, connectTimeout: 20000, responseType: 'text' };
          if (o.json !== undefined) { req.data = o.json; headers['Content-Type'] = headers['Content-Type'] || 'application/json'; }
          const res = await cap.request(req);
          const text = typeof res.data === 'string' ? res.data : JSON.stringify(res.data);
          return { status: res.status, headers: res.headers || {}, text };
        } catch (e) {
          const m = String((e && (e.message || e.code)) || e);
          if (!/not implemented|unimplemented|not available/i.test(m)) throw e;
          // otherwise fall through to fetch()
        }
      }
      const ctl = new AbortController();
      const to = setTimeout(() => ctl.abort(), timeout);
      try {
        const init = { method, headers, signal: ctl.signal };
        if (o.json !== undefined) { init.body = JSON.stringify(o.json); headers['Content-Type'] = headers['Content-Type'] || 'application/json'; }
        const r = await fetch(o.url, init);
        const text = await r.text();
        const h = {};
        r.headers.forEach((v, k) => { h[k] = v; });
        return { status: r.status, headers: h, text };
      } finally { clearTimeout(to); }
    },
  };
})();
