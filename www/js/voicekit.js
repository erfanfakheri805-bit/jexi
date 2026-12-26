/* Jexi - installs an offline Persian voice (a normal Android text-to-speech engine) by itself */
(function () {
  'use strict';
  const J = window.J;
  const HOSTS = ['https://huggingface.co', 'https://hf-mirror.com'];
  const REPO = '/csukuangfj/sherpa-onnx-apk';
  const FALLBACK_VERSIONS = ['1.12.20', '1.12.10', '1.12.0', '1.11.5', '1.11.0', '1.10.46', '1.10.40', '1.10.30', '1.10.20'];
  const VOICES = ['vits-piper-fa_IR-amir-medium', 'vits-piper-fa_IR-gyro-medium'];

  const st = () => J.S.settings.voiceKit;
  let timer = null;
  const K = { onEvent: null, progress: { pct: 0, state: 'none' } };
  const emit = (ev) => { try { if (K.onEvent) K.onEvent(ev); } catch (e) { J.logErr('voicekit.emit', e); } };
  const semver = (v) => v.split('.').map((x) => parseInt(x, 10) || 0);
  const cmp = (a, b) => { const x = semver(a); const y = semver(b); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (y[i] || 0) - (x[i] || 0); } return 0; };

  K.available = () => J.native.has('JexiVoice');

  async function head(url) {
    try { const r = await J.http.request({ url, method: 'HEAD', timeout: 15000 }); return r.status >= 200 && r.status < 400; } catch (e) { return false; }
  }

  async function listVersions(host) {
    try {
      const r = await J.http.request({ url: host + '/api/models' + REPO.replace('/csukuangfj', '/csukuangfj') + '/tree/main/tts-engine-new', timeout: 20000 });
      if (r.status !== 200) return [];
      const arr = JSON.parse(r.text);
      return arr.map((x) => String(x.path || '').split('/').pop()).filter((v) => /^\d+\.\d+\.\d+$/.test(v));
    } catch (e) { return []; }
  }

  /** find a downloadable engine APK for this phone's CPU */
  K.resolve = async function (abi) {
    for (const host of HOSTS) {
      let versions = await listVersions(host);
      if (!versions.length) versions = FALLBACK_VERSIONS.slice();
      versions.sort(cmp);
      for (const v of versions.slice(0, 6)) {
        for (const voice of VOICES) {
          const url = host + REPO + '/resolve/main/tts-engine-new/' + v + '/sherpa-onnx-' + v + '-' + abi + '-fa-tts-engine-' + voice + '.apk';
          if (await head(url)) return { url, version: v, voice };
        }
      }
    }
    return null;
  };

  K.start = async function (opts) {
    opts = opts || {};
    if (!K.available()) return { ok: false, reason: 'unsupported' };
    let abi = 'arm64-v8a';
    try { const info = await J.native.callPlug('JexiVoice', 'info'); abi = info.abi || abi; } catch (e) { /* default */ }
    emit({ type: 'looking' });
    const found = await K.resolve(abi);
    if (!found) return { ok: false, reason: 'not_found' };
    const s = st();
    s.state = 'downloading'; s.version = found.version; J.save();
    try {
      await J.native.callPlug('JexiVoice', 'download', { url: found.url, file: 'jexi-persian-voice.apk', mobile: !!opts.mobile });
    } catch (e) { s.state = 'failed'; J.save(); return { ok: false, reason: 'start', message: String((e && e.message) || e) }; }
    K.watch();
    emit({ type: 'progress', pct: 0, state: 'downloading' });
    return { ok: true, found };
  };

  function stopWatch() { if (timer) { clearInterval(timer); timer = null; } }

  K.watch = function () {
    if (timer) return;
    let last = -1;
    let stuck = 0;
    timer = setInterval(async () => {
      try {
        const s = st();
        if (s.state !== 'downloading') { stopWatch(); return; }
        const r = await J.native.callPlug('JexiVoice', 'status');
        const total = r.total > 0 ? r.total : 85e6;
        const pct = Math.max(0, Math.min(99, Math.round(((r.bytes || 0) / total) * 100)));
        K.progress = { pct, state: r.state };
        if (r.state === 'done') { stopWatch(); s.state = 'downloaded'; J.save(); emit({ type: 'downloaded' }); await K.install(); return; }
        if (r.state === 'failed' || r.state === 'none') { stopWatch(); s.state = 'failed'; J.save(); emit({ type: 'failed', message: 'دانلود صدای فارسی انجام نشد؛ اینترنت یا دسترسی به سرور مشکل داره.' }); return; }
        if (r.state === 'downloading' && r.bytes === last) stuck++; else stuck = 0;
        last = r.bytes;
        if (stuck > 100) { stopWatch(); s.state = 'failed'; J.save(); emit({ type: 'failed', message: 'دانلود گیر کرد؛ اینترنت یا فیلترینگ مانع شد.' }); return; }
        emit({ type: 'progress', pct, state: r.state });
      } catch (e) { J.logErr('voicekit.poll', e); }
    }, 2000);
  };

  K.install = async function () {
    const s = st();
    try {
      await J.native.callPlug('JexiVoice', 'install');
      s.state = 'installing'; J.save();
      emit({ type: 'installing' });
      return true;
    } catch (e) {
      const m = String((e && e.message) || e);
      if (/not_allowed/.test(m)) { emit({ type: 'need_permission' }); return false; }
      s.state = 'failed'; J.save();
      emit({ type: 'failed', message: 'نصب انجام نشد (' + m.slice(0, 80) + '). فایل دانلودشده «jexi-persian-voice.apk» داخل پوشهٔ برنامه است.' });
      return false;
    }
  };

  K.allowInstall = async function () { try { await J.native.callPlug('JexiVoice', 'openInstallSettings'); } catch (e) { /* ignore */ } };

  /** what is the state of the offline Persian voice on this phone? */
  K.state = async function () {
    const caps = await J.voice.refreshCaps();
    let info = {};
    if (K.available()) { try { info = await J.native.callPlug('JexiVoice', 'info'); } catch (e) { /* ignore */ } }
    return { ttsFa: !!caps.ttsFa, engine: caps.ttsEngine || '', engineInstalled: !!info.engineInstalled, enginePkg: info.enginePkg || '', apkReady: !!info.apkReady, canInstall: info.canInstall !== false, abi: info.abi || '' };
  };

  /** the engine app is on the phone: make Jexi use it (even if it does not announce Persian) */
  K.activate = async function (pkg) {
    try { await J.native.call('ttsUseEngine', { pkg, force: true }); } catch (e) { return false; }
    await J.sleep(2500);
    let caps = await J.voice.refreshCaps();
    if (!caps.ttsFa) { await J.sleep(2500); caps = await J.voice.refreshCaps(); }
    if (caps.ttsFa) { const s = st(); s.state = 'ready'; J.save(); emit({ type: 'ready', engine: caps.ttsEngine }); return true; }
    return false;
  };

  /** runs at start-up and when the user comes back from the installer */
  K.autoActivate = async function () {
    if (!K.available()) return false;
    const s = await K.state();
    if (s.ttsFa || !s.engineInstalled) return !!s.ttsFa;
    return K.activate(s.enginePkg);
  };

  K.afterInstall = async function () {
    if (!K.available()) return false;
    const was = st().state;
    const s = await K.state();
    if (s.ttsFa) { if (was === 'installing') { st().state = 'ready'; J.save(); emit({ type: 'ready', engine: s.engine }); } return true; }
    if (s.engineInstalled) {
      const ok = await K.activate(s.enginePkg);
      if (!ok) emit({ type: 'not_ready' });
      return ok;
    }
    if (was === 'installing') emit({ type: 'not_installed' });
    return false;
  };

  K.openEngine = async function (pkg) { try { await J.native.callPlug('JexiVoice', 'openEngineApp', { pkg }); return true; } catch (e) { return false; } };

  K.cancel = async function () {
    stopWatch();
    try { await J.native.callPlug('JexiVoice', 'cancel'); } catch (e) { /* ignore */ }
    st().state = 'none'; J.save();
    emit({ type: 'cancelled' });
  };

  K.resume = function () { if (st().state === 'downloading') K.watch(); };

  J.voiceKit = K;
})();
