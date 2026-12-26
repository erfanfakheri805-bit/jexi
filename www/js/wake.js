/* Jexi - "Hey Jexi": always-listening wake phrase (offline, foreground service) */
(function () {
  'use strict';
  const J = window.J;
  const W = {};
  const hasPlug = () => J.native.has('JexiWake');
  W.available = hasPlug;

  /** variants of what the offline recognizer may hear for the wake phrase */
  W.variants = function () {
    const ai = (J.S.profile.aiName || 'جکسی').trim();
    const set = new Set();
    const add = (x) => { x = J.norm(x); if (x.length >= 3) set.add(x); };
    [ai, 'هی ' + ai, 'های ' + ai, 'ای ' + ai].forEach(add);
    if (ai.length >= 4) {
      const mid = ai.slice(0, Math.floor(ai.length / 2)) + ' ' + ai.slice(Math.floor(ai.length / 2));
      add(mid); add('هی ' + mid);
    }
    (J.S.settings.wake.variants || []).forEach(add);
    return Array.from(set);
  };

  W.configure = async function () {
    if (!hasPlug()) return;
    const ai = J.S.profile.aiName || 'جکسی';
    await J.native.callPlug('JexiWake', 'configure', {
      variants: W.variants(),
      grammar: J.S.settings.wake.variants || [],
      grammarOn: J.S.settings.wake.grammarOn !== false,
      title: ai + ' گوش‌به‌زنگه',
      text: 'بگو «هی ' + ai + '» — برای خاموش کردن، دکمهٔ «خاموش» رو بزن',
      stopLabel: 'خاموش',
      alertTitle: ai,
      alertText: 'صدام کردی؟ بزن تا گوش بدم 🎤',
    });
  };

  W.status = async function () {
    if (!hasPlug()) return { unsupported: true };
    try { return await J.native.callPlug('JexiWake', 'status'); } catch (e) { return { unsupported: true, error: String((e && e.message) || e) }; }
  };

  W.start = async function () {
    if (!hasPlug()) return { ok: false, reason: 'unsupported' };
    if (!(await J.perm('mic'))) return { ok: false, reason: 'no_permission' };
    try {
      await W.configure();
      await J.native.callPlug('JexiWake', 'start');
      J.S.settings.wake.on = true; J.save();
      return { ok: true };
    } catch (e) {
      const m = String((e && e.message) || e);
      return { ok: false, reason: /no_model/.test(m) ? 'no_model' : /no_permission/.test(m) ? 'no_permission' : 'error', message: m };
    }
  };

  W.stop = async function () {
    J.S.settings.wake.on = false; J.save();
    if (hasPlug()) { try { await J.native.callPlug('JexiWake', 'stop'); } catch (e) { /* ignore */ } }
  };

  /** the listener now pauses itself whenever the Jexi screen is in front; this only clears the "tap to talk" alert */
  W.pause = async function () {};
  W.dismissAlert = async function () {
    if (!hasPlug()) return;
    try { await J.native.callPlug('JexiWake', 'dismissAlert'); } catch (e) { /* ignore */ }
  };

  W.openOverlay = async function () { try { await J.native.callPlug('JexiWake', 'openOverlaySettings'); } catch (e) { /* ignore */ } };

  /** learn how the offline recognizer writes the wake phrase for THIS user's voice */
  W.enrollOnce = async function () {
    const r = await J.voice.listen({ engine: 'vosk', maxMs: 6000 });
    if (r && r.text) {
      const t = J.norm(r.text);
      if (t.length >= 3) {
        const list = J.S.settings.wake.variants;
        if (list.indexOf(t) < 0) list.push(t);
        if (list.length > 24) list.shift();
        J.save();
        return { ok: true, text: t };
      }
    }
    return { ok: false, message: (r && r.message) || 'چیزی نشنیدم' };
  };

  J.wake = W;
})();
