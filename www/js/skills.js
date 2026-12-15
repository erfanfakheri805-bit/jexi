/* Jexi - the conversation engine: understands a sentence, acts, answers (offline first, brain second) */
(function () {
  'use strict';
  const J = window.J;
  let pending = null; // {type:'confirm'|'slot', ...}
  let failures = 0;
  const flags = { mission: false, operating: false, stopOp: false };
  const env = () => ({ aiName: J.S.profile.aiName, userName: J.S.profile.userName, now: new Date() });
  const fmtMoney = (n) => J.fmtNum(n) + ' تومان';

  async function showResult(io, r, tool, args) {
    if (!r) return;
    if (r.choices) {
      io.choices({
        prompt: 'کدوم یکی؟',
        items: r.choices.map((c) => ({ label: c.label, run: async () => showResult(io, await J.tools.act(tool, c.args), tool, c.args) })),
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
    if (kind === 'joke') return io.say(J.joke());
    if (kind === 'roast') return io.say(J.S.profile.tone === 'pro' ? 'ترجیح می‌دم با احترام حرف بزنم 😊 ولی اگه خواستی، از تنظیمات لحن «تیکه‌انداز» رو انتخاب کن.' : J.roast());
    if (kind === 'brief') return brief(io);
    const map = { howru: 'howru', who: 'who', thanks: 'thanks', cheer: 'cheer', support: 'support', friend: 'friend', present: 'present', goodnight: 'goodnight', crisis: 'crisis' };
    return io.say(J.say(map[kind] || 'unknown_short'));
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
      case 'notifications': return act('notifications', {});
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
      case 'operate': {
        const h = io.confirm({ label: 'می‌خوای «' + a.goal + '» رو خودم روی صفحه انجام بدم؟ هر لحظه بگی «بس کن» متوقف می‌شم و هیچ‌وقت پرداخت یا انتقال پول انجام نمی‌دم.', yes: () => { if (h && h.close) h.close(true); pending = null; operator(io, a.goal); }, no: () => { if (h && h.close) h.close(false); pending = null; io.say(J.say('cancelled')); } });
        pending = { type: 'confirm', c: { tool: '_operate', args: a }, handle: h, custom: true };
        return;
      }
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
        for (const a of out.actions.slice(0, 4)) {
          if (!J.tools.run[a.tool]) continue;
          await showResult(io, await J.tools.act(a.tool, a.args), a.tool, a.args);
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
    const words = J.norm(text).split(' ').length;
    if (words >= 3 || failures >= 2) {
      io.say(J.say('unknown_nobrain'));
      io.choices({ prompt: '', items: [{ label: '🧠 وصل کردن مغز هوشمند', run: async () => io.gotoTab('settings') }] });
    } else {
      io.say(J.say('unknown_short'));
    }
  }

  // ---- entry point ---------------------------------------------------------------------------------------
  async function handle(text, io) {
    text = String(text || '').trim();
    if (!text) return;
    if (pending) {
      if (pending.type === 'confirm') {
        const yn = J.nlu.yesNo(text);
        if (yn) {
          if (pending.custom) {
            const h = pending.handle;
            const goal = pending.c.args.goal;
            pending = null;
            if (h && h.close) h.close(yn === 'yes');
            if (yn === 'yes') operator(io, goal); else io.say(J.say('cancelled'));
            return;
          }
          return answer(yn === 'yes', io);
        }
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
    const m = J.nlu.match(text, env());
    if (m) { failures = 0; return runIntent(m, io); }
    return fallback(text, io);
  }

  function greeting(io) {
    const lines = [J.say(J.greetKind())];
    io.say(lines[0], { noSave: true });
    const hints = [];
    const open = J.S.tasks.filter((x) => !x.done);
    if (open.length) hints.push('کارهای باز: ' + J.faDigits(open.length) + ' تا');
    const m = J.income.mission();
    if (m && !m.done && !m.doneToday) hints.push('ماموریت درآمدی امروز آماده‌ست 🎯');
    if (hints.length) io.say(hints.join(' • '), { noSave: true });
  }

  J.engine = { handle, greeting, answer, brief, isOperating: () => flags.operating };
})();
