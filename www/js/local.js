/* Jexi - "make yourself smarter": downloads and runs an offline AI brain on the phone, by itself */
(function () {
  'use strict';
  const J = window.J;

  // Qwen3 models in Google's LiteRT-LM format (Apache-2.0, public, no login). Second URL = mirror.
  const MODELS = {
    q06: {
      key: 'q06', title: 'سبک و سریع', params: '۰٫۶ میلیارد پارامتر', file: 'qwen3_0.6b_nothink_q4_block32_ekv1280.litertlm', mb: 340, minBytes: 300e6,
      urls: [
        'https://huggingface.co/litert-community/Qwen3-0.6B-int4/resolve/main/qwen3_0.6b_nothink_q4_block32_ekv1280.litertlm',
        'https://hf-mirror.com/litert-community/Qwen3-0.6B-int4/resolve/main/qwen3_0.6b_nothink_q4_block32_ekv1280.litertlm',
      ],
    },
    q17: {
      key: 'q17', title: 'هوشمندتر', params: '۱٫۷ میلیارد پارامتر', file: 'Qwen3_1.7B.litertlm', mb: 1760, minBytes: 1.6e9,
      urls: [
        'https://huggingface.co/litert-community/Qwen3-1.7B/resolve/main/Qwen3_1.7B.litertlm',
        'https://hf-mirror.com/litert-community/Qwen3-1.7B/resolve/main/Qwen3_1.7B.litertlm',
      ],
    },
  };

  const st = () => J.S.settings.local;
  let timer = null;
  const L = { models: MODELS, onEvent: null, progress: { pct: 0, state: 'none' }, loaded: false };
  const emit = (ev) => { try { if (L.onEvent) L.onEvent(ev); } catch (e) { J.logErr('local.emit', e); } };
  const sizeText = (mb) => (mb >= 1000 ? J.faDigits((mb / 1024).toFixed(1)).replace('.', '٫') + ' گیگابایت' : J.faDigits(Math.round(mb)) + ' مگابایت');
  L.sizeText = sizeText;

  L.info = async function () {
    if (!J.native.hasBrain()) return { supported: false, reason: 'not_in_build' };
    try { return await J.native.callBrain('info'); } catch (e) { return { supported: false, reason: String((e && e.message) || e) }; }
  };

  L.recommend = function (info) {
    if (!info || !info.supported) return null;
    const free = info.freeMB || 0;
    if ((info.ramMB || 0) >= 6200 && free >= MODELS.q17.mb * 1.25 + 400) return MODELS.q17;
    return MODELS.q06;
  };

  L.start = async function (opts) {
    opts = opts || {};
    const info = await L.info();
    if (!info.supported) return { ok: false, reason: 'unsupported', info };
    const m = MODELS[opts.model] || L.recommend(info);
    if ((info.freeMB || 0) < m.mb * 1.15 + 150) return { ok: false, reason: 'space', info, model: m };
    const s = st();
    s.model = m.key; s.urlIdx = opts.urlIdx || 0; s.mobile = !!opts.mobile; s.state = 'downloading'; s.ready = false;
    J.save();
    try {
      await J.native.callBrain('download', { url: m.urls[s.urlIdx], file: m.file, mobile: s.mobile });
    } catch (e) {
      s.state = 'failed'; J.save();
      return { ok: false, reason: 'start', message: String((e && e.message) || e), model: m };
    }
    L.progress = { pct: 0, state: 'downloading' };
    L.watch();
    emit({ type: 'progress', pct: 0, state: 'downloading' });
    return { ok: true, model: m, info };
  };

  function stopWatch() { if (timer) { clearInterval(timer); timer = null; } }

  L.watch = function () {
    if (timer) return;
    let lastBytes = -1;
    let stuck = 0;
    timer = setInterval(async () => {
      try {
        const s = st();
        if (s.state !== 'downloading') { stopWatch(); return; }
        const m = MODELS[s.model];
        const r = await J.native.callBrain('downloadStatus');
        const total = r.total > 0 ? r.total : m.mb * 1e6;
        const pct = Math.max(0, Math.min(99, Math.round(((r.bytes || 0) / total) * 100)));
        L.progress = { pct, state: r.state, bytes: r.bytes || 0, total };
        if (r.state === 'done') { stopWatch(); await finish(m, r); return; }
        if (r.state === 'failed') { stopWatch(); await failed(m, 'download_failed'); return; }
        if (r.state === 'none') { stopWatch(); await failed(m, 'download_missing'); return; }
        if (r.state === 'downloading' && r.bytes === lastBytes) stuck++; else stuck = 0;
        lastBytes = r.bytes;
        if (stuck > 100) { stopWatch(); await failed(m, 'stuck'); return; }
        emit({ type: 'progress', pct, state: r.state, bytes: r.bytes, total });
      } catch (e) { J.logErr('local.poll', e); }
    }, 2000);
  };

  async function failed(m, why) {
    const s = st();
    if (s.urlIdx + 1 < m.urls.length) {
      emit({ type: 'retry', why });
      const r = await L.start({ model: m.key, urlIdx: s.urlIdx + 1, mobile: s.mobile });
      if (r.ok) return;
    }
    s.state = 'failed'; s.ready = false; J.save();
    emit({ type: 'failed', message: why === 'stuck' ? 'دانلود گیر کرد؛ اینترنت یا فیلترینگ مانع شد.' : 'دانلود مغز انجام نشد؛ اینترنت یا دسترسی به سرور مدل مشکل داره.' });
  }

  async function finish(m, r) {
    if ((r.size || 0) < m.minBytes) { await failed(m, 'too_small'); return; }
    await L.activate();
  }

  L.activate = async function () {
    const s = st();
    const m = MODELS[s.model];
    if (!m) return false;
    emit({ type: 'loading' });
    try {
      const info = await L.info();
      const f = (info.files || []).find((x) => x.name === m.file);
      if (!f) throw new Error('model_file_missing');
      await J.native.callBrain('load', { path: f.path });
      s.ready = true; s.state = 'ready';
      J.S.settings.provider = 'local';
      L.loaded = true;
      J.save();
      emit({ type: 'ready', model: m });
      return true;
    } catch (e) {
      s.ready = false; s.state = 'failed'; L.loaded = false; J.save();
      emit({ type: 'failed', message: 'مغز دانلود شد ولی روی این گوشی بالا نیومد (' + String((e && e.message) || e).slice(0, 90) + '). شاید رم کم باشه؛ مدل سبک‌تر رو امتحان کن.' });
      return false;
    }
  };

  /** make sure the model is in memory before the first question */
  L.ensureLoaded = async function () {
    if (L.loaded) return;
    const info = await L.info();
    if (info.loaded) { L.loaded = true; return; }
    const ok = await L.activate();
    if (!ok) throw new Error('local_not_ready');
  };

  L.generate = async function (system, history, user) {
    const call = J.native.callBrain('generate', { system, history, user });
    const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('generate_timeout')), 180000));
    const r = await Promise.race([call, timeout]);
    return r && r.text ? r.text : '';
  };

  L.cancel = async function () {
    stopWatch();
    try { await J.native.callBrain('cancelDownload'); } catch (e) { /* ignore */ }
    const s = st(); s.state = 'none'; J.save();
    emit({ type: 'cancelled' });
  };

  L.remove = async function () {
    stopWatch();
    try { await J.native.callBrain('deleteModels'); } catch (e) { /* ignore */ }
    const s = st(); s.state = 'none'; s.ready = false; L.loaded = false;
    if (J.S.settings.provider === 'local') J.S.settings.provider = 'none';
    J.save();
    emit({ type: 'removed' });
  };

  L.resume = function () {
    if (st().state === 'downloading') L.watch();
  };

  J.local = L;
})();
