/* Jexi - voice: speech to text (system / offline Vosk) and text to speech */
(function () {
  'use strict';
  const J = window.J;
  const caps = { sttSystem: false, vosk: false, ttsReady: false, ttsFa: false, loaded: false };
  let listening = false;
  let sttResolve = null;
  let sttOnPartial = null;
  let sttTriedVosk = false;
  let sttTimer = null;
  let speakResolve = null;
  let speakTimer = null;
  let hintShown = false;
  const hooks = { onSpeak: null, onListenState: null };

  const ERR = {
    1: 'اینترنت کند بود', 2: 'اینترنت نیست', 3: 'میکروفون مشکل داره', 4: 'سرویس تشخیص گفتار جواب نداد', 5: 'خطای داخلی تشخیص گفتار',
    6: 'چیزی نشنیدم', 7: 'متوجه نشدم', 8: 'میکروفون مشغوله', 9: 'اجازهٔ میکروفون نیست', 10: 'درخواست زیاد بود', 11: 'ارتباط قطع شد',
    12: 'زبان فارسی روی این سرویس پشتیبانی نمی‌شه', 13: 'بستهٔ زبان فارسی نصب نیست',
  };

  async function refreshCaps() {
    try {
      const r = await J.native.call('getDeviceInfo');
      caps.sttSystem = !!r.sttSystem;
      caps.vosk = !!r.voskModel;
      caps.ttsReady = !!r.ttsReady;
      caps.ttsFa = !!r.ttsFa;
      caps.ttsEngine = r.ttsEngine || '';
      caps.loaded = true;
      caps.info = r;
    } catch (e) { /* not on device */ }
    return caps;
  }

  function finishStt(res) {
    clearTimeout(sttTimer);
    listening = false;
    const cb = sttResolve;
    sttResolve = null;
    sttOnPartial = null;
    if (hooks.onListenState) hooks.onListenState(false);
    if (cb) cb(res);
  }

  function onStt(ev) {
    if (!sttResolve) return;
    if (ev.type === 'ready') { if (hooks.onListenState) hooks.onListenState(true); return; }
    if (ev.type === 'partial') { if (sttOnPartial) sttOnPartial(ev.text); return; }
    if (ev.type === 'final') { finishStt({ text: (ev.text || '').trim(), engine: ev.engine }); return; }
    if (ev.type === 'error') {
      const st = J.S.settings.stt;
      const retry = ev.engine === 'system' && caps.vosk && !sttTriedVosk && st !== 'system' && [2, 3, 4, 5, 11, 12, 13, -1].indexOf(ev.code) >= 0;
      if (retry) {
        sttTriedVosk = true;
        J.native.call('sttStart', { engine: 'vosk', lang: 'fa-IR', maxMs: 12000 }).catch(() => finishStt({ error: 'no_engine' }));
        return;
      }
      let msg = ERR[ev.code] || 'مشکل در تشخیص صدا';
      if (ev.engine === 'vosk') msg = ev.text === 'no_speech' || /no_speech/.test(ev.text || '') ? 'چیزی نشنیدم' : 'تشخیص آفلاین مشکل داشت';
      finishStt({ error: ev.code, message: msg, engine: ev.engine, nomatch: ev.code === 6 || ev.code === 7 || /no_speech/.test(ev.text || '') });
    }
  }

  async function init() {
    await refreshCaps();
    J.native.on('stt', onStt);
    J.native.on('ttsDone', () => { endSpeak(); });
    setTimeout(refreshCaps, 2500);
  }

  async function listen(opts) {
    opts = opts || {};
    if (listening) return { error: 'busy' };
    const ok = await J.perm('mic');
    if (!ok) return { error: 9, message: 'اجازهٔ میکروفون رو ندادی. از تب «توانایی‌ها» فعالش کن.' };
    stopSpeaking();
    listening = true;
    sttTriedVosk = false;
    sttOnPartial = opts.onPartial || null;
    return new Promise((resolve) => {
      sttResolve = resolve;
      sttTimer = setTimeout(() => {
        J.native.call('sttCancel').catch(() => {});
        finishStt({ error: 6, message: 'چیزی نشنیدم', nomatch: true });
      }, 20000);
      J.native.call('sttStart', { engine: opts.engine || J.S.settings.stt || 'auto', lang: 'fa-IR', maxMs: opts.maxMs || 12000 }).catch((e) => {
        const m = String((e && e.message) || e);
        finishStt({ error: 'no_engine', message: /no_engine/.test(m) ? 'روی این گوشی هیچ موتور تشخیص گفتاری پیدا نشد. اگه بیلد با مدل آفلاین ساخته نشده، «سرویس‌های گوگل» یا یه صفحه‌کلید با تایپ صوتی لازمه.' : 'میکروفون شروع نشد.' });
      });
    });
  }

  function stopListening() {
    if (!listening) return;
    J.native.call('sttStop').catch(() => {});
    // a final result normally follows; make sure we never hang
    setTimeout(() => { if (listening && sttResolve) { J.native.call('sttCancel').catch(() => {}); finishStt({ error: 6, nomatch: true, message: 'چیزی نشنیدم' }); } }, 2500);
  }

  function endSpeak() {
    clearTimeout(speakTimer);
    const cb = speakResolve;
    speakResolve = null;
    if (hooks.onSpeak) hooks.onSpeak(false);
    if (cb) cb();
  }

  function cleanForSpeech(t) {
    return J.speechText(J.stripEmoji(String(t)))
      .replace(/[*_`#>]/g, ' ')
      .replace(/https?:\/\/\S+/g, ' لینک ')
      .replace(/[•·]/g, '، ')
      .replace(/\n+/g, '. ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  async function speak(text) {
    if (!J.S.settings.speak) return;
    const t = cleanForSpeech(text);
    if (!t) return;
    if (!caps.loaded) await refreshCaps();
    if (!caps.ttsReady && J.native.available()) { await J.sleep(600); await refreshCaps(); }
    if (!caps.ttsFa) {
      if (!hintShown && caps.loaded) {
        hintShown = true;
        J.toast && J.toast('صدای فارسی روی گوشی نصب نیست؛ فعلاً فقط می‌نویسم. از «توانایی‌ها» می‌تونی تنظیمات صدا رو باز کنی.', 6000);
      }
      return;
    }
    return new Promise((resolve) => {
      speakResolve = resolve;
      if (hooks.onSpeak) hooks.onSpeak(true);
      speakTimer = setTimeout(endSpeak, Math.min(60000, 2500 + t.length * 110));
      J.native.call('ttsSpeak', { text: t, lang: 'fa', rate: J.S.settings.speechRate || 1.0, pitch: 1.0 }).then((r) => {
        if (r && r.ok === false) endSpeak();
      }).catch(() => endSpeak());
    });
  }

  function stopSpeaking() {
    J.native.call('ttsStop').catch(() => {});
    if (speakResolve) endSpeak();
  }

  J.voice = { init, listen, stopListening, speak, stopSpeaking, caps, refreshCaps, hooks, isListening: () => listening };
})();
