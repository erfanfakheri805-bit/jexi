/* Jexi - the conversation engine: understands a sentence, acts, answers (offline first, brain second) */
(function () {
  'use strict';
  const J = window.J;
  let pending = null; // {type:'confirm'|'slot', ...}
  let failures = 0;
  const flags = { mission: false, operating: false, stopOp: false };
  let lastText = '';
  const env = () => ({ aiName: J.S.profile.aiName, userName: J.S.profile.userName, now: new Date() });
  const fmtMoney = (n) => J.fmtNum(n) + ' تومان';

  async function showResult(io, r, tool, args) {
    if (!r) return;
    if (r.choices) {
      io.choices({
        prompt: 'کدوم یکی؟',
        items: r.choices.map((c) => ({
          label: c.label,
          run: async () => {
            const q = (args && (args.to || args.name)) || '';
            if (q && c.args && c.args.number) J.learn.addNick(q, c.args.to || '', c.args.number);
            await showResult(io, await J.tools.act(tool, c.args), tool, c.args);
          },
        })),
      });
      return;
    }
    if (r.confirm) { askConfirm(io, r.confirm); return; }
    if (r.say) io.say(r.say, { ok: r.ok });
  }

  function askConfirm(io, c) {
    const handle = io.confirm({ label: c.label, yes: () => answer(true, io), no: () => answer(false, io) });
    pending = { type: 'confirm', c, handle };
  }

  async function answer(yes, io) {
    if (!pending || pending.type !== 'confirm') return;
    const c = pending.c;
    if (pending.handle && pending.handle.close) pending.handle.close(yes);
    pending = null;
    if (c.run) { await c.run(yes); return; }
    if (!yes) { io.say(J.say('cancelled')); return; }
    const r = await J.tools.act(c.tool, c.args, { confirmed: true });
    await showResult(io, r, c.tool, c.args);
  }

  function askSlot(io, field, args, intent, prompt) {
    pending = { type: 'slot', field, args, intent };
    io.say(prompt);
  }

  function fillSlot(p, text) {
    const n = J.norm(text);
    if (/^(بیخیال|نه|لغو|کنسل|ولش کن|بیخیالش|نمیخوام|نمی خوام)$/.test(n)) return 'cancel';
    const a = Object.assign({}, p.args);
    const d = J.wordsToDigits(J.nlu.protectWeekdays(n));
    const clean = (s) => s.trim().replace(/^(به|برای|با)\s+/, '').trim();
    if (p.field === 'name') a.name = clean(text);
    else if (p.field === 'to') a.to = clean(text);
    else if (p.field === 'text') a.text = text.trim();
    else if (p.field === 'time') {
      const c = J.nlu.parseClock(d, { allowBare: true, preferAm: /بیدار/.test(a.label || '') });
      if (!c) return null;
      a.h = c.h; a.m = c.m;
    } else if (p.field === 'dur') {
      const s = J.nlu.parseDuration(d) || (/^\d+$/.test(d) ? parseInt(d, 10) * 60 : null);
      if (!s) return null;
      a.sec = s;
    } else if (p.field === 'when') {
      const w = J.nlu.parseWhen(d, new Date());
      if (!w) return null;
      a.at = w.date.getTime(); a.assumed = w.assumed;
    }
    return { intent: p.intent, args: a };
  }

  // ---- income -------------------------------------------------------------------------------
  function incomeSay(io, a) {
    const I = J.income;
    if (a.op === 'log') {
      const rep = I.logIncome(a.amount, '');
      if (!rep) { io.say('مبلغ رو متوجه نشدم.'); return; }
      io.say('ثبت شد: ' + fmtMoney(a.amount) + ' 💰\nجمع این ماه: ' + fmtMoney(rep.month) + (rep.goal ? ' (' + J.faDigits(rep.pct) + '٪ از هدفت)' : ''));
      return;
    }
    if (a.op === 'report') {
      const r = I.report();
      io.say('گزارش درآمدت 📊\nاین هفته: ' + fmtMoney(r.week) + '\nاین ماه: ' + fmtMoney(r.month) + (r.goal ? ' (' + J.faDigits(r.pct) + '٪ از هدف ' + fmtMoney(r.goal) + ')' : '') + '\nکل ثبت‌شده: ' + fmtMoney(r.total) + (r.count ? '' : '\nهنوز چیزی ثبت نکردی؛ بگو «درآمد امروز رو ثبت کن ۵۰۰ هزار».'));
      return;
    }
    if (a.op === 'mission') {
      const m = I.mission();
      if (!m) { io.say('هنوز مسیر درآمدی انتخاب نکردی. بیا در یه دقیقه پروفایلت رو بسازیم و بهترین مسیرها رو بهت نشون بدم.'); io.gotoTab('missions'); return; }
      if (m.done) { io.say('این مسیر رو کامل کردی 👏 یه مسیر دیگه انتخاب کن یا همین مسیر رو ادامه بده و قیمتت رو ببر بالا.'); io.gotoTab('missions'); return; }
      flags.mission = true;
      io.say('🎯 ماموریت امروز (' + J.faDigits(m.idx + 1) + ' از ' + J.faDigits(m.total) + ') در مسیر «' + m.path.title + '»:\n' + m.text + '\n\nوقتی انجامش دادی بگو «انجام شد».');
      return;
    }
    const top = I.recommend().slice(0, 3);
    io.say('این مسیرها با مهارت‌ها و وقتت بیشتر جور درمیاد:\n' + top.map((x, i) => J.faDigits(i + 1) + '. ' + x.path.icon + ' ' + x.path.title + ' (' + J.faDigits(x.pct) + '٪ تناسب، اولین درآمد معمولاً ' + x.path.first + ')').join('\n') + '\n\n' + I.WARN + '\n\nبرای شروع، تب «ماموریت‌ها» رو باز کن.');
    io.gotoTab('missions');
  }

  // ---- brief ---------------------------------------------------------------------------------
  async function brief(io) {
    const lines = [J.fmtDateFa(new Date()) + ' — ساعت ' + J.faDigits(J.fmtTimeFa(new Date()))];
    const open = J.S.tasks.filter((x) => !x.done);
    if (open.length) lines.push('کارهای باز: ' + J.faDigits(open.length) + ' تا (اولیش: ' + open[0].text + ')');
    const upcoming = J.S.reminders.filter((r) => r.at > Date.now() && r.at < Date.now() + 86400000);
    if (upcoming.length) lines.push('یادآوری‌های ۲۴ ساعت آینده: ' + upcoming.map((r) => r.text).join('، '));
    const m = J.income.mission();
    if (m && !m.done) lines.push('🎯 ماموریت درآمدی: ' + m.text);
    io.say(lines.join('\n'));
    const w = await J.tools.run.weather({});
    if (w.ok) io.say(w.say);
  }

  // ---- talk -----------------------------------------------------------------------------------
  async function talk(io, kind) {
    if (kind === 'greet') return io.say(J.say(J.greetKind()));
    if (kind === 'joke') return io.say(J.joke(), { mood: 'happy' });
    if (kind === 'roast') return io.say(J.S.profile.tone === 'pro' ? 'ترجیح می‌دم با احترام حرف بزنم 😊 ولی اگه خواستی، از تنظیمات لحن «تیکه‌انداز» رو انتخاب کن.' : J.roast());
    if (kind === 'brief') return brief(io);
    const map = { howru: 'howru', who: 'who', thanks: 'thanks', cheer: 'cheer', support: 'support', friend: 'friend', present: 'present', goodnight: 'goodnight', crisis: 'crisis' };
    const mood = ({ thanks: 'happy', cheer: 'happy', friend: 'happy', howru: 'happy', support: 'sad', crisis: 'sad' })[kind] || '';
    return io.say(J.say(map[kind] || 'unknown_short'), { mood });
  }

  // ---- operator (multi-step on-screen work) -------------------------------------------------------
  async function operator(io, goal) {
    if (flags.operating) { io.say('همین الان یه کار دارم انجام می‌دم؛ بگو «بس کن» تا متوقفش کنم.'); return; }
    if (!J.brain.configured() || J.brain.kind() !== 'openai') { io.say('انجام کار روی صفحه به یه مغز سریع آنلاین نیاز داره (از تنظیمات وصلش کن) و دسترسی «کنترل صفحه» هم باید روشن باشه.'); return; }
    flags.operating = true; flags.stopOp = false;
    io.status('دارم روی صفحه کار می‌کنم…');
    try {
      const r = await J.brain.operate(goal, { stopped: () => flags.stopOp, onStep: (t) => io.status(t) });
      io.say(r.say || 'تموم شد.');
    } catch (e) { io.say('وسط کار خطا خورد: ' + J.brain.explain(e)); }
    flags.operating = false;
    io.status('');
  }

  // ---- "make yourself smarter": download + activate the offline brain ---------------------------
  async function startUpgrade(io, m, mobile) {
    const r = await J.local.start({ model: m.key, mobile: !!mobile });
    if (r.ok) {
      io.say('شروع شد! دارم مغز «' + m.title + '» (' + J.local.sizeText(m.mb) + ') رو دانلود می‌کنم. می‌تونی از برنامه بیرون بری؛ دانلود ادامه پیدا می‌کنه. وقتی تموم شد خودم فعالش می‌کنم و بهت خبر می‌دم 🧠' + (mobile ? '' : '\n(فقط با وای‌فای دانلود می‌شه تا حجم اینترنتت نسوزه.)'));
      if (!mobile) io.choices({ prompt: '', items: [{ label: '📶 با دیتای همراه هم دانلود کن', run: async () => { await J.local.cancel(); await startUpgrade(io, m, true); } }] });
      return;
    }
    if (r.reason === 'space') { io.say('جای خالی گوشی برای این مغز کافی نیست (حدود ' + J.local.sizeText(Math.round(m.mb * 1.15 + 150)) + ' لازمه). یه کم جا باز کن و دوباره بگو «خودت رو باهوش‌تر کن».'); return; }
    io.say('نتونستم دانلود رو شروع کنم' + (r.message ? ' (' + String(r.message).slice(0, 80) + ')' : '') + '.');
  }

  async function upgrade(io, op) {
    const st = J.S.settings.local;
    const info = await J.local.info();
    if (!info.supported) {
      io.say('این نسخهٔ برنامه مغز آفلاین نداره (بیلد ساده ساخته شده یا اندروید گوشی خیلی قدیمیه). راه دیگه: توی «تنظیمات» یه کلید رایگان Gemini یا Groq وصل کن تا هوشمندتر بشم.');
      io.choices({ prompt: '', items: [{ label: '⚙️ باز کردن تنظیمات مغز', run: async () => io.gotoTab('settings') }] });
      return;
    }
    if (st.ready && st.state === 'ready') {
      const m = J.local.models[st.model];
      const bigger = J.local.recommend(info);
      io.say('مغز آفلاینم همین الان فعاله ✅ (' + m.title + '، ' + m.params + '). بدون اینترنت هم فکر می‌کنم.' + (bigger && bigger.key !== m.key && op !== 'status' ? '\nگوشیت رم کافی داره؛ می‌تونم مغز بزرگ‌تر و هوشمندتر (' + J.local.sizeText(bigger.mb) + ') هم بذارم.' : ''));
      if (bigger && bigger.key !== m.key && op !== 'status') io.choices({ prompt: '', items: [{ label: '🚀 مغز بزرگ‌تر', run: async () => startUpgrade(io, bigger, false) }] });
      return;
    }
    if (st.state === 'downloading') { io.say('دارم مغز جدیدم رو دانلود می‌کنم: ' + J.faDigits(J.local.progress.pct || 0) + '٪ ⏳'); return; }
    if (op === 'status') { io.say('هنوز مغز آفلاین ندارم. بگو «خودت رو باهوش‌تر کن» تا خودم دانلودش کنم.'); return; }
    const m = J.local.recommend(info);
    if ((info.freeMB || 0) < m.mb * 1.15 + 150) { io.say('جای خالی گوشی برای مغز آفلاین کافی نیست. حدود ' + J.local.sizeText(Math.round(m.mb * 1.15 + 150)) + ' جا لازمه.'); return; }
    askConfirm(io, {
      label: 'برای اینکه خودم رو باهوش‌تر کنم یه مغز آفلاین «' + m.title + '» (' + m.params + '، حدود ' + J.local.sizeText(m.mb) + ') دانلود می‌کنم. فقط یک بار، فقط با وای‌فای؛ بعدش بدون اینترنت و رایگان فکر می‌کنم.\nصادقانه: از مدل‌های بزرگ آنلاین ضعیف‌ترم و فارسی‌م متوسطه، ولی خصوصی و همیشه همراهتم. شروع کنم؟',
      run: async (yes) => { if (yes) await startUpgrade(io, m, false); else io.say(J.say('cancelled')); },
    });
  }

  // ---- always listening ("Hey Jexi") ---------------------------------------------------------------
  function wakeFail(r) {
    if (r.reason === 'no_permission') return 'اجازهٔ میکروفون رو نداری؛ از تب «توانایی‌ها» فعالش کن.';
    if (r.reason === 'no_model') return 'مدل تشخیص گفتار آفلاین تو این بیلد نیست، پس نمی‌تونم همیشه گوش بدم.';
    if (r.reason === 'unsupported') return 'گوش‌دادن همیشگی تو این بیلد نیست (نسخهٔ ساده ساخته شده).';
    return 'روشن نشد' + (r.message ? ' (' + String(r.message).slice(0, 90) + ')' : '') + '.';
  }

  async function wakeIntent(io, on) {
    if (!J.wake.available()) { io.say('گوش‌دادن همیشگی تو این بیلد نیست (نسخهٔ ساده ساخته شده). فعلاً می‌تونی از دکمهٔ دستیار یا اعلان دائمی استفاده کنی.'); return; }
    if (!on) { await J.wake.stop(); io.say('باشه، دیگه همیشه گوش نمی‌دم. هر وقت خواستی بگو «همیشه گوش به زنگ باش».'); return; }
    const st = await J.wake.status();
    if (!st.model) { io.say('برای «هی ' + (J.S.profile.aiName || 'جکسی') + '» به مدل تشخیص گفتار آفلاین نیاز دارم و تو این بیلد نیست.'); return; }
    askConfirm(io, {
      label: 'روشنش کنم؟ یه اعلان دائمی می‌ذاره و میکروفون همیشه باز می‌مونه (باتری بیشتری مصرف می‌شه). همه‌چیز فقط روی خود گوشی پردازش می‌شه. برای دقت بهتر، از تنظیمات «آموزش صدای من» رو هم انجام بده.',
      run: async (yes) => {
        if (!yes) { io.say(J.say('cancelled')); return; }
        const r = await J.wake.start();
        io.say(r.ok ? 'روشن شد 🎙️ بگو «هی ' + (J.S.profile.aiName || 'جکسی') + '»!' + (st.overlay ? '' : '\n(برای اینکه وقتی تو برنامهٔ دیگه‌ای هستی هم بیام جلو، از «توانایی‌ها» اجازهٔ «نمایش روی برنامه‌ها» رو بده.)') : wakeFail(r), { mood: r.ok ? 'happy' : '' });
      },
    });
  }

  // ---- offline Persian voice ------------------------------------------------------------------------
  async function voiceInstall(io) {
    const st = await J.voiceKit.state();
    if (st.ttsFa) { io.say('صدای فارسی همین الان آماده‌ست ✅' + (st.engine ? ' (موتور: ' + st.engine + ')' : '') + '. اگه صدا نمیاد، تو تنظیمات «جواب‌ها رو با صدا بگو» رو روشن کن.'); return; }
    if (st.engineInstalled) {
      io.say('موتور صدای فارسی روی گوشی نصبه (دوباره دانلود لازم نیست)؛ دارم فعالش می‌کنم…');
      const ok = await J.voiceKit.activate(st.enginePkg);
      if (ok) { io.say('فعال شد 🎉 از این به بعد باهات حرف می‌زنم.', { mood: 'happy', silent: true }); J.voice.speak(J.tpl('سلام {u}! حالا می‌تونم باهات حرف بزنم.')); }
      else {
        io.say('موتور نصبه ولی هنوز صدا نمیده. بعضی گوشی‌ها لازم دارن یک بار برنامهٔ موتور باز بشه یا از تنظیمات صدا انتخابش کنی.');
        io.choices({ prompt: '', items: [
          { label: '▶️ باز کردن برنامهٔ موتور', run: async () => { await J.voiceKit.openEngine(st.enginePkg); } },
          { label: '⚙️ تنظیمات صدای گوشی', run: async () => { await J.native.call('openSettings', { page: 'tts' }); } },
          { label: '🔍 دوباره امتحان', run: async () => voiceInstall(io) },
        ] });
      }
      return;
    }
    if (!J.voiceKit.available()) { io.say('نصب خودکار صدا تو این بیلد نیست. یه موتور «تبدیل متن به گفتار فارسی» نصب کن و در تنظیمات صدای گوشی فعالش کن؛ بعدش جکسی خودش پیداش می‌کنه.'); return; }
    if (st.apkReady) {
      askConfirm(io, { label: 'فایل نصب صدا قبلاً دانلود شده. بدون دانلود دوباره، همین الان نصبش کنم؟ (اندروید ازت تأیید می‌گیره)', run: async (yes) => { if (!yes) { io.say(J.say('cancelled')); return; } const ok = await J.voiceKit.install(); if (ok) io.say('صفحهٔ نصب باز شد؛ «نصب» رو بزن 🔊'); } });
      return;
    }
    askConfirm(io, {
      label: 'گوشی‌ت صدای فارسی نداره. می‌تونم یه موتور صدای فارسی آفلاین (حدود ۸۵ مگابایت) دانلود و نصب کنم؛ اندروید موقع نصب ازت تأیید می‌گیره و بعدش جکسی خودش ازش استفاده می‌کنه. شروع کنم؟',
      run: async (yes) => {
        if (!yes) { io.say(J.say('cancelled')); return; }
        const r = await J.voiceKit.start({});
        if (r.ok) io.say('دارم صدا رو دانلود می‌کنم (فقط با وای‌فای). وقتی تموم شد صفحهٔ نصب اندروید باز می‌شه؛ «نصب» رو بزن 🔊');
        else io.say(r.reason === 'not_found' ? 'سرور صدا در دسترس نیست (احتمالاً فیلترینگ). با فیلترشکن دوباره بگو «صدای فارسی نصب کن».' : 'نتونستم دانلود رو شروع کنم.');
      },
    });
  }

  // ---- status report (so problems can be described exactly) ----------------------------------------
  async function diag(io) {
    const L = ['گزارش وضعیت جکسی (نسخهٔ ۱٫۳)'];
    let info = {}; let perms = {};
    try { info = await J.native.call('getDeviceInfo'); } catch (e) { L.push('بخش اندرویدی: در دسترس نیست'); }
    try { perms = await J.native.call('checkPermissions'); } catch (e) { /* ignore */ }
    L.push('گوشی: ' + (info.brand || '?') + ' ' + (info.model || '') + ' · اندروید API ' + (info.sdk || '?') + ' · باتری ' + (info.battery != null ? info.battery : '?') + '٪');
    L.push('بخش‌های این بیلد: مغز آفلاین ' + (J.native.has('JexiBrain') ? '✓' : '✗') + ' · هی‌جکسی ' + (J.native.has('JexiWake') ? '✓' : '✗') + ' · پیام‌ها ' + (J.native.has('JexiMsg') ? '✓' : '✗') + ' · نصب صدا ' + (J.native.has('JexiVoice') ? '✓' : '✗'));
    L.push('اجازه‌ها: ' + ['mic', 'contacts', 'call', 'sms', 'location'].map((k) => k + '=' + (perms[k] || '?')).join(' ، '));
    L.push('تشخیص گفتار: گوشی=' + (info.sttSystem ? '✓' : '✗') + ' آفلاین=' + (info.voskModel ? '✓' : '✗') + ' (انتخاب: ' + J.S.settings.stt + ')');
    L.push('صدای فارسی: ' + (info.ttsFa ? '✓' : '✗') + ' موتور=' + (info.ttsEngine || 'پیش‌فرض'));
    L.push('کنترل صفحه=' + (info.a11y ? '✓' : '✗') + ' ، خواندن اعلان‌ها=' + (info.notifListener ? '✓' : '✗'));
    L.push('تنظیمات: تأیید قبل از اقدام=' + J.S.settings.confirm + ' ، مکالمهٔ پیوسته=' + J.S.settings.callMode + ' ، قفل‌صفحه=' + J.S.settings.lockScreen + ' ، مغز=' + J.S.settings.provider + '/' + J.S.settings.local.state);
    if (J.wake.available()) {
      const w = await J.wake.status();
      L.push('هی‌جکسی: اجرا=' + (w.running ? '✓' : '✗') + ' مدل=' + (w.model ? '✓' : '✗') + ' نمایش‌روی‌برنامه‌ها=' + (w.overlay ? '✓' : '✗') + (w.heard ? ' ، آخرین شنیده: «' + w.heard + '»' : '') + (w.error ? ' ، خطا: ' + w.error : '') + ' ، آموزش‌دیده=' + (J.S.settings.wake.variants || []).length);
    }
    const errs = J.S.errors.slice(-4).map((e) => e.w + ': ' + e.m);
    L.push('خطاهای اخیر: ' + (errs.length ? errs.join(' | ') : 'ندارد'));
    const txt = L.join('\n');
    io.say(txt, { noSave: true });
    io.choices({ prompt: '', items: [{ label: '📋 کپی گزارش', run: async () => { try { await J.native.call('copyText', { text: txt }); io.say('کپی شد؛ می‌تونی برای پشتیبان بفرستی.', { silent: true }); } catch (e) { io.say('کپی نشد.', { silent: true }); } } }] });
  }

  // ---- run one understood intent -----------------------------------------------------------------
  async function runIntent(m, io) {
    const a = m.args;
    const act = async (tool, args) => showResult(io, await J.tools.act(tool, args), tool, args);
    switch (m.intent) {
      case 'stop': flags.stopOp = true; J.voice.stopSpeaking(); io.stop(); return;
      case 'talk_crisis': return io.say(J.say('crisis'));
      case 'flashlight': return act('flashlight', { on: a.on });
      case 'call':
        if (!a.name && !a.number) return askSlot(io, 'name', a, 'call', 'به کی زنگ بزنم؟');
        return act('call', a);
      case 'sms':
        if (!a.to) return askSlot(io, 'to', a, 'sms', 'پیام رو برای کی بفرستم؟');
        if (!a.text) return askSlot(io, 'text', a, 'sms', 'متن پیام چی باشه؟');
        return act('sms', a);
      case 'alarm':
        if (a.h == null) return askSlot(io, 'time', a, 'alarm', 'آلارم رو برای چه ساعتی بذارم؟');
        return act('alarm', a);
      case 'timer':
        if (!a.sec) return askSlot(io, 'dur', a, 'timer', 'تایمر چند دقیقه باشه؟');
        return act('timer', a);
      case 'remind': {
        if (!a.text) return askSlot(io, 'text', a, 'remind', 'چی رو یادآوری کنم؟');
        if (!a.at) return askSlot(io, 'when', a, 'remind', 'کی یادآوری کنم؟ (مثلاً «فردا ساعت ۹» یا «۱۰ دقیقه دیگه»)');
        const r = await J.tools.act('remind', a);
        if (r.ok && a.assumed) r.say += '\n(ساعت دقیق نگفتی، گذاشتم ۹ صبح.)';
        return showResult(io, r, 'remind', a);
      }
      case 'camera': return act('camera', a);
      case 'open_app': return act('open_app', { name: a.app });
      case 'settings': return act('settings', a);
      case 'volume': return act('volume', a);
      case 'media': return act('media', a);
      case 'time': return act('time', {});
      case 'date': return act('date', {});
      case 'battery': return act('battery', {});
      case 'weather': return act('weather', a);
      case 'notifications': return act('messages', {});
      case 'search': return act('search', a);
      case 'maps': return act('maps', a);
      case 'identity':
        if (a.kind === 'ai') { J.S.profile.aiName = a.name; J.save(); io.refreshNames && io.refreshNames(); return io.say('عالیه! از این به بعد اسمم «' + a.name + '» ـه 😎'); }
        J.S.profile.userName = a.name; J.save();
        return io.say('خوشحالم از آشنایی، ' + a.name + '! از این به بعد همین صدات می‌کنم.');
      case 'remember': return act('remember', a);
      case 'forget': J.S.facts = []; J.save(); return io.say('حافظهٔ چیزایی که ازت می‌دونستم رو پاک کردم.');
      case 'note': return act('note', a);
      case 'task': return act('task', a);
      case 'system': return act('system', a);
      case 'screen':
        if (a.op === 'read') return act('screen_read', {});
        if (a.op === 'scroll') return act('screen_scroll', a);
        if (a.op === 'click') return act('screen_click', a);
        if (a.op === 'type') return act('screen_type', a);
        return;
      case 'operate':
        return askConfirm(io, { label: 'می‌خوای «' + a.goal + '» رو خودم روی صفحه انجام بدم؟ هر لحظه بگی «بس کن» متوقف می‌شم و هیچ‌وقت پرداخت یا انتقال پول انجام نمی‌دم.', run: async (yes) => { if (yes) operator(io, a.goal); else io.say(J.say('cancelled')); } });
      case 'diag': return diag(io);
      case 'bye':
        io.say(J.say('bye'), { mood: 'happy' });
        if (io.endCall) io.endCall();
        return;
      case 'listen':
        if (io.startCall) { io.say(J.say('ack'), { silent: true }); io.startCall(false); }
        return;
      case 'meant': {
        const prev = m.prevText;
        if (!prev || !a.text) return io.say('نفهمیدم منظورت چی بوده؛ بگو «منظورم … بود».');
        J.learn.addAlias(prev, a.text);
        io.say('باشه، یاد گرفتم: وقتی بگی «' + prev + '» یعنی «' + a.text + '». انجامش می‌دم 👍', { silent: true });
        return handle(a.text, io, true);
      }
      case 'qa':
        if (!J.learn.addQA(a.q, a.a)) return io.say('نفهمیدم چی رو یاد بگیرم؛ بگو «وقتی پرسیدم X بگو Y».');
        return io.say('باشه! از این به بعد وقتی بپرسی «' + a.q + '» می‌گم «' + a.a + '» ✅');
      case 'calc': {
        if (a.value === null || a.value === undefined) return io.say('این محاسبه جواب نداره 😅');
        const v = a.value;
        const txt = Number.isInteger(v) ? (Math.abs(v) >= 1000 ? J.fmtNum(v) : J.faDigits(String(v))) : J.faDigits(String(v).replace('.', '٫'));
        return io.say(J.faDigits(a.expr) + ' = ' + txt);
      }
      case 'dice': {
        if (a.kind === 'dice') return io.say('تاس رو انداختم: ' + J.faDigits(1 + Math.floor(Math.random() * 6)) + ' 🎲');
        if (a.kind === 'coin') return io.say(Math.random() < 0.5 ? 'شیر 🪙' : 'خط 🪙');
        const lo = Math.min(a.lo, a.hi); const hi = Math.max(a.lo, a.hi);
        return io.say('عددم: ' + J.faDigits(lo + Math.floor(Math.random() * (hi - lo + 1))) + ' 🎯');
      }
      case 'upgrade': return upgrade(io, a.op);
      case 'reply':
        if (!a.text) return askSlot(io, 'text', a, 'reply', 'چی بنویسم؟');
        return act('reply', a);
      case 'wake': return wakeIntent(io, a.on);
      case 'voiceinstall': return voiceInstall(io);
      case 'teach':
        if (!J.learn.addAlias(a.phrase, a.cmd)) return io.say('نفهمیدم چی رو یاد بگیرم؛ بگو «وقتی گفتم X یعنی Y».');
        return io.say('باشه! از این به بعد وقتی بگی «' + a.phrase + '» یعنی «' + a.cmd + '» و همونو انجام می‌دم ✅');
      case 'wrong':
        return io.say(J.learn.forgetLast() ? 'باشه، اون رو فراموش کردم.' : 'چیزی که تازه یاد گرفته باشم پیدا نکردم.');
      case 'income': return incomeSay(io, a);
      case 'help': return io.say(J.helpText());
      case 'talk': return talk(io, a.kind);
      default: return fallback(m.text, io);
    }
  }

  // ---- brain / fallback ------------------------------------------------------------------------------
  async function fallback(text, io) {
    if (J.brain.configured()) {
      io.typing(true);
      try {
        const out = await J.brain.ask(text, { onWait: (s) => io.status('منتظر نوبت سرویس رایگان… ' + J.faDigits(s) + ' ثانیه') });
        io.typing(false);
        io.status('');
        if (out.say) io.say(out.say);
        const done = [];
        for (const a of out.actions.slice(0, 4)) {
          if (!J.tools.run[a.tool]) continue;
          const r = await J.tools.act(a.tool, a.args);
          done.push({ a, r });
          await showResult(io, r, a.tool, a.args);
        }
        if (done.length && done.every((x) => x.r && x.r.ok && !x.r.confirm && !x.r.choices) && !done.some((x) => x.a.tool === 'call' || x.a.tool === 'sms')) {
          if (J.learn.add(text, done.map((x) => ({ tool: x.a.tool, args: x.a.args })))) io.say('✨ این دستور رو یاد گرفتم؛ دفعهٔ بعد خودم، سریع و بدون مغز آنلاین انجامش می‌دم. (اگه اشتباه بود بگو «اشتباه بود».)', { silent: true });
        }
        if (!out.say && !out.actions.length) io.say(J.say('unknown_short'));
      } catch (e) {
        io.typing(false);
        io.status('');
        io.say('⚠️ ' + J.brain.explain(e));
      }
      return;
    }
    failures++;
    const sug = J.rank(text, CATALOG, (x) => x.t, 0.3).slice(0, 3).map((r) => r.item);
    if (sug.length) {
      io.say(J.say('unknown_short'));
      io.choices({
        prompt: 'منظورت یکی از این‌ها بود؟ (انتخاب کنی، یادش می‌گیرم)',
        items: sug.map((x) => ({ label: x.t, run: async () => { if (x.learn) J.learn.addAlias(text, x.t); await handle(x.t, io, true); } })),
      });
      return;
    }
    const words = J.norm(text).split(' ').length;
    if (words >= 3 || failures >= 2) {
      io.say(J.say('unknown_nobrain'));
      io.choices({ prompt: '', items: [{ label: '🧠 وصل کردن مغز هوشمند', run: async () => io.gotoTab('settings') }] });
    } else {
      io.say(J.say('unknown_short'));
    }
  }

  // example commands used for "did you mean ...?" (learn: true = safe to remember the exact sentence)
  const CATALOG = [
    { t: 'چراغ قوه رو روشن کن', learn: true }, { t: 'چراغ قوه رو خاموش کن', learn: true }, { t: 'ساعت چنده', learn: true }, { t: 'باتری چنده', learn: true },
    { t: 'هوا چطوره', learn: true }, { t: 'صدا رو زیاد کن', learn: true }, { t: 'صدا رو کم کن', learn: true }, { t: 'آهنگ بعدی', learn: true }, { t: 'آهنگ قبلی', learn: true },
    { t: 'برگرد', learn: true }, { t: 'برو صفحه اصلی', learn: true }, { t: 'پیام های جدید رو بخون', learn: true }, { t: 'اعلان هام رو بخون', learn: true },
    { t: 'ماموریت امروز', learn: true }, { t: 'چطور پول دربیارم', learn: true }, { t: 'دوربین رو باز کن', learn: true }, { t: 'یه جوک بگو', learn: true },
    { t: 'کارهام چیه', learn: true }, { t: 'یادداشت هام رو بخون', learn: true }, { t: 'خودت رو باهوش تر کن', learn: true }, { t: 'همیشه گوش به زنگ باش', learn: true },
    { t: 'صدای فارسی نصب کن', learn: true }, { t: 'اسکرین شات بگیر', learn: true }, { t: 'گوشی رو قفل کن', learn: true },
    { t: 'به مامان زنگ بزن', learn: false }, { t: 'به علی پیامک بده که دیر میرسم', learn: false }, { t: 'ساعت ۷ صبح بیدارم کن', learn: false },
    { t: 'تایمر ۱۰ دقیقه بذار', learn: false }, { t: 'فردا ساعت ۹ یادم بنداز برم دکتر', learn: false }, { t: 'اینستاگرام رو باز کن', learn: false },
    { t: 'سرچ کن بهترین رستوران', learn: false }, { t: 'مسیر تا میدان آزادی', learn: false },
  ];

  // ---- entry point ---------------------------------------------------------------------------------------
  async function handle(text, io, internal) {
    text = String(text || '').trim();
    if (!text) return;
    const prevText = lastText;
    if (!internal) lastText = text;
    if (pending) {
      if (pending.type === 'confirm') {
        const yn = J.nlu.yesNo(text);
        if (yn) return answer(yn === 'yes', io);
        if (pending.handle && pending.handle.close) pending.handle.close(null);
        pending = null;
      } else if (pending.type === 'slot') {
        const p = pending;
        pending = null;
        const filled = fillSlot(p, text);
        if (filled === 'cancel') { io.say(J.say('cancelled')); return; }
        if (filled) return runIntent(filled, io);
      }
    }
    if (flags.mission && /^(انجام شد|انجامش دادم|انجام دادم|تموم شد|تمام شد|ماموریت انجام شد)$/.test(J.norm(text))) {
      flags.mission = false;
      const m = J.income.completeStep();
      const streak = J.S.income.streak.count;
      io.say('آفرین! ✅ این قدم ثبت شد' + (streak > 1 ? ' و ' + J.faDigits(streak) + ' روزه پشت‌سرهم داری کار می‌کنی 🔥' : '.') + (m && !m.done ? '\nماموریت بعدی رو فردا بهت می‌دم؛ یا همین الان بگو «ماموریت امروز».' : '\nاین مسیر رو تموم کردی! 👏'));
      return;
    }
    const al = J.learn.alias(text);
    if (al) text = al;
    const qa = J.learn.qa(text);
    if (qa) { io.say(qa.a); return; }
    const m = J.nlu.match(text, env());
    if (m) { failures = 0; m.prevText = prevText; return runIntent(m, io); }
    const learned = J.learn.find(text);
    if (learned) {
      J.learn.hit(learned);
      for (const a of learned.a) { if (J.tools.run[a.tool]) await showResult(io, await J.tools.act(a.tool, a.args), a.tool, a.args); }
      return;
    }
    return fallback(text, io);
  }

  const MISSED = {
    friend: ['چند روزه ندیدمت {u}! دلم برات تنگ شده بود 🥹', 'خوش برگشتی {u}! نبودنت حس شد.'],
    roast: ['اوه، یادت اومد منم وجود دارم؟ {n} روزه نیومدی 😏 داشتم از بی‌کاری خودم رو آپدیت می‌کردم.', 'بالاخره! فکر کردم منو با یه اپ دیگه عوض کردی {u}.'],
    pro: ['خوش آمدید {u}. چند روز بود که غایب بودید.'],
  };
  async function greeting(io, prevOpen) {
    io.say(J.say(J.greetKind()), { noSave: true, silent: true });
    const gap = prevOpen ? (Date.now() - prevOpen) / 86400000 : 0;
    if (gap >= 2) {
      const arr = MISSED[J.S.profile.tone] || MISSED.friend;
      io.say(J.tpl(J.pick(arr)).replace('{n}', J.faDigits(Math.floor(gap))), { noSave: true, silent: true });
    }
    const hints = [];
    const open = J.S.tasks.filter((x) => !x.done);
    if (open.length) hints.push('کارهای باز: ' + J.faDigits(open.length) + ' تا');
    const m = J.income.mission();
    if (m && !m.done && !m.doneToday) hints.push('ماموریت درآمدی امروز آماده‌ست 🎯');
    if (hints.length) io.say(hints.join(' • '), { noSave: true, silent: true });
    try {
      const b = await J.tools.run.battery();
      if (b.ok && b.data && b.data.battery >= 0 && b.data.battery <= 20 && !b.data.charging) {
        const tone = J.S.profile.tone;
        io.say(tone === 'roast' ? 'باتری ' + J.faDigits(b.data.battery) + ' درصده. من که نمی‌میرم ولی تو بدون شارژ بی‌دفاعی… شارژر رو بزن 🔌😏' : 'باتری ' + J.faDigits(b.data.battery) + ' درصد مونده؛ شارژر رو وصل کن 🔌', { noSave: true, silent: true });
      }
    } catch (e) { /* ignore */ }
    if (!J.S.settings.local.ready && J.native.hasBrain() && J.S.settings.local.state === 'none' && J.S.stats.opens > 2 && J.S.stats.opens % 5 === 0 && J.S.settings.provider === 'none') {
      io.say('راستی! اگه بگی «خودت رو باهوش‌تر کن»، خودم یه مغز آفلاین دانلود و نصب می‌کنم 🧠', { noSave: true, silent: true });
    }
  }

  J.engine = { handle, greeting, answer, brief, isOperating: () => flags.operating };
})();
