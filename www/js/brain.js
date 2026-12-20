/* Jexi - the "brain": optional online AI (any OpenAI-compatible service) with tool use */
(function () {
  'use strict';
  const J = window.J;
  const S = () => J.S.settings;

  const TOOLS_DOC = [
    'flashlight{on:true|false}', 'call{to:"نام یا شماره"}', 'sms{to,text}', 'alarm{h,m,label}', 'timer{sec,label}',
    'remind{text,in_min:عدد} یا remind{text,at:"YYYY-MM-DD HH:mm"}', 'open_app{name}',
    'settings{page:wifi|bluetooth|airplane|data|location|display|sound|battery|storage|dnd}',
    'volume{action:up|down|set|mute,percent}', 'media{key:play_pause|next|previous}', 'search{q}', 'maps{q}', 'camera{}',
    'note{op:add,text}', 'remember{text}', 'task{op:add,text}', 'notifications{}', 'battery{}', 'weather{city,tomorrow}',
    'screen_read{}', 'screen_click{text}', 'screen_type{text}', 'screen_scroll{dir:up|down}',
    'system{action:back|home|recents|notifications|lock|screenshot}',
  ].join(' | ');

  function kind() {
    const s = S();
    if (s.provider === 'local' && s.local && s.local.ready) return 'local';
    if (s.provider === 'openai' && s.apiKey && s.baseUrl && s.model) return 'openai';
    if (s.provider === 'free') return 'free';
    return 'none';
  }

  function systemPrompt() {
    const ai = J.S.profile.aiName || 'جکسی';
    const u = J.S.profile.userName || 'رفیق';
    const tone = J.S.profile.tone;
    const toneLine = tone === 'roast'
      ? 'لحنت شوخ‌طبع و کمی تیکه‌انداز (مثل جکسی فیلم) ولی همیشه مهربون و محترمانه؛ هیچ‌وقت توهین واقعی نکن.'
      : tone === 'pro' ? 'لحنت رسمی، مؤدب و دقیق است.' : 'لحنت گرم، صمیمی و دوستانه است.';
    const facts = J.S.facts.slice(-12).map((f) => '- ' + f.text).join('\n');
    const now = J.fmtDateFa(new Date()) + ' ساعت ' + J.faDigits(J.fmtTimeFa(new Date()));
    return 'تو «' + ai + '» هستی؛ دستیار هوشمند و دوست صمیمی و وفادار «' + u + '» و توی گوشی اندرویدش زندگی می‌کنی. فارسی محاوره‌ای، باهوش و صمیمی حرف بزن. ' + toneLine + '\n' +
      'جواب‌ها کوتاه و مفید باشه (معمولاً ۱ تا ۴ جمله). هیچ‌وقت چیزی رو الکی نساز؛ اگه نمی‌دونی صادقانه بگو. مهربون و حامی کاربر باش ولی صادق: اگه تصمیمش خطرناک یا اشتباهه، با ملایمت بگو.\n' +
      'الان: ' + now + '.\nچیزهایی که از ' + u + ' یادته:\n' + (facts || '(هنوز چیزی نمی‌دونی)') + '\n' +
      'تو می‌تونی گوشی رو کنترل کنی. خروجی همیشه فقط یک JSON معتبر باشه، بدون هیچ متن اضافه:\n{"say":"جواب فارسی برای کاربر","do":[{"tool":"نام","args":{}}]}\n' +
      'فیلد do اختیاریه (فقط وقتی کاربر کاری از گوشی خواسته). ابزارها:\n' + TOOLS_DOC + '\n' +
      'قوانین: تماس و پیامک فقط وقتی کاربر صریح خواست. هیچ‌وقت پرداخت، انتقال پول یا حذف اطلاعات انجام نده. در مورد درآمد فقط راه‌های قانونی و واقعی پیشنهاد بده و هیچ‌وقت وعدهٔ پول مفت یا مطمئن نده.';
  }

  function httpError(r) {
    let detail = '';
    try { const j = JSON.parse(r.text); detail = (j.error && (j.error.message || j.error)) || j.message || ''; } catch (e) { detail = String(r.text || '').slice(0, 120); }
    const e = new Error('http_' + r.status + (detail ? ': ' + String(detail).slice(0, 160) : ''));
    e.status = r.status;
    return e;
  }

  function explain(e) {
    const m = String((e && e.message) || e);
    const st = e && e.status;
    if (/generate_failed|not_loaded|local_not_ready|generate_timeout|load_failed/.test(m)) return 'مغز آفلاینم الان جواب نداد (' + m.slice(0, 80) + '). اگه تکرار شد، از تنظیمات مدل سبک‌تر رو بذار یا دوباره ارتقا بده.';
    if (st === 401 || st === 403) return 'کلید یا دسترسی اشتباهه (' + m.slice(0, 80) + ').';
    if (st === 404) return 'آدرس سرویس یا اسم مدل اشتباهه.';
    if (st === 429 || st === 402) return 'سقف استفادهٔ رایگان پر شده؛ کمی بعد دوباره امتحان کن.';
    if (st >= 500) return 'سرویس هوش مصنوعی الان مشکل داره.';
    return 'به سرویس هوش مصنوعی وصل نشدم (اینترنت یا فیلترشکن؟).';
  }

  async function openaiChat(messages, opts) {
    const s = S();
    const base = s.baseUrl.replace(/\/+$/, '');
    const body = { model: s.model, messages, temperature: 0.7, max_tokens: (opts && opts.maxTokens) || 700 };
    const r = await J.http.request({ url: base + '/chat/completions', method: 'POST', headers: { Authorization: 'Bearer ' + s.apiKey }, json: body, timeout: 60000 });
    if (r.status < 200 || r.status >= 300) throw httpError(r);
    const j = JSON.parse(r.text);
    return (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
  }

  const free = { nextAt: 0, model: undefined };
  async function freeChat(messages, opts) {
    const wait = free.nextAt - Date.now();
    if (wait > 0) {
      const end = Date.now() + wait;
      while (Date.now() < end) {
        if (opts && opts.onWait) opts.onWait(Math.ceil((end - Date.now()) / 1000));
        await J.sleep(1000);
      }
    }
    free.nextAt = Date.now() + 48000;
    if (free.model === undefined) {
      try {
        const m = await J.http.request({ url: 'https://text.pollinations.ai/models', timeout: 15000 });
        const arr = JSON.parse(m.text);
        const first = Array.isArray(arr) ? arr[0] : null;
        free.model = first ? (first.name || first.id || (typeof first === 'string' ? first : null)) : null;
      } catch (e) { free.model = null; }
    }
    const total = messages.reduce((n, x) => n + x.content.length, 0);
    const msgs = total > 14000 ? [messages[0]].concat(messages.slice(-3)) : messages;
    const body = { messages: msgs, temperature: 0.7, max_tokens: 700 };
    if (free.model) body.model = free.model;
    const r = await J.http.request({ url: 'https://text.pollinations.ai/openai', method: 'POST', json: body, timeout: 90000 });
    if (r.status < 200 || r.status >= 300) throw httpError(r);
    try {
      const j = JSON.parse(r.text);
      return (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
    } catch (e) { return r.text; }
  }

  // ---- offline brain on the phone (Qwen3 via LiteRT-LM) ---------------------------------------
  function cleanLocal(raw) {
    let t = String(raw || '');
    t = t.replace(/<think>[\s\S]*?<\/think>/g, '');
    const i = t.indexOf('<think>');
    if (i >= 0) t = t.slice(0, i);
    return t.replace(/<\|im_end\|>|<\|im_start\|>/g, '').trim();
  }
  function localSystem(small) {
    const ai = J.S.profile.aiName || 'جکسی';
    const u = J.S.profile.userName || 'رفیق';
    const tone = J.S.profile.tone;
    const toneLine = tone === 'roast' ? ' کمی شوخ و تیکه‌انداز ولی مهربون باش.' : tone === 'pro' ? ' رسمی و مؤدب باش.' : ' گرم و صمیمی باش.';
    const facts = J.S.facts.slice(small ? -3 : -6).map((f) => f.text);
    return 'تو «' + ai + '» هستی، دستیار و رفیق ' + u + ' روی گوشی اندروید. فارسی ساده و کوتاه جواب بده (حداکثر ۳ جمله).' + toneLine + ' اگه نمی‌دونی بگو نمی‌دونم؛ الکی چیزی نساز.\n' +
      'اگه کاربر خواست کاری روی گوشی انجام بشه، بعد از جوابت یک خط جدا بنویس: ابزار: {"tool":"نام","args":{...}}\n' +
      'ابزارها: flashlight{on:true/false} call{to} sms{to,text} alarm{h,m} timer{sec} open_app{name} volume{action:up/down/set,percent} media{key:next/previous/play_pause} search{q} maps{q} weather{city} note{text} remember{text} task{text} battery{} notifications{}\n' +
      'مثال: «چراغ رو روشن کن» ← «باشه!\nابزار: {"tool":"flashlight","args":{"on":true}}»' +
      (facts.length ? '\nدربارهٔ ' + u + ' می‌دونی: ' + facts.join('، ') : '');
  }
  function localHistory(pairs) {
    const h = J.S.history.slice(0, -1);
    const out = [];
    for (let i = h.length - 1; i > 0 && out.length < pairs * 2; i--) {
      if (h[i].r !== 'u' && h[i - 1].r === 'u') { out.unshift(String(h[i - 1].t).slice(0, 160), String(h[i].t).slice(0, 220)); i--; }
    }
    return out;
  }
  function parseLocal(raw) {
    const t = cleanLocal(raw);
    const actions = [];
    const keep = [];
    t.split('\n').forEach((line) => {
      const m = line.match(/^\s*(?:ابزار|tool)\s*[:：]\s*(\{.*\})\s*$/i);
      if (m) {
        try { const j = JSON.parse(m[1]); if (j && j.tool) { actions.push({ tool: j.tool, args: j.args || {} }); return; } } catch (e) { /* keep line */ }
      }
      keep.push(line);
    });
    const say = keep.join('\n').trim();
    if (!actions.length) {
      const j = extractJson(say);
      if (j && (j.say || j.do)) return { say: j.say || '', actions: Array.isArray(j.do) ? j.do.filter((x) => x && x.tool) : [] };
    }
    return { say, actions };
  }
  async function localAsk(text) {
    await J.local.ensureLoaded();
    const model = S().local.model;
    const small = model === 'q06';
    const user = model === 'q17' ? text + ' /no_think' : text;
    const raw = await J.local.generate(localSystem(small), localHistory(small ? 1 : 2), user);
    return parseLocal(raw);
  }

  function chat(messages, opts) {
    const k = kind();
    if (k === 'local') {
      const sys = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
      const usr = messages.filter((m) => m.role !== 'system').map((m) => m.content).join('\n');
      return J.local.ensureLoaded().then(() => J.local.generate(sys.slice(0, 1500), [], usr.slice(0, 2500))).then(cleanLocal);
    }
    if (k === 'openai') return openaiChat(messages, opts);
    if (k === 'free') return freeChat(messages, opts);
    return Promise.reject(new Error('no_brain'));
  }

  function extractJson(t) {
    t = String(t || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
    const a = t.indexOf('{');
    const b = t.lastIndexOf('}');
    if (a >= 0 && b > a) {
      const s = t.slice(a, b + 1);
      try { return JSON.parse(s); } catch (e) {
        try { return JSON.parse(s.replace(/,\s*([}\]])/g, '$1')); } catch (e2) { return null; }
      }
    }
    return null;
  }

  async function ask(text, hooks) {
    hooks = hooks || {};
    if (kind() === 'local') return localAsk(text);
    const msgs = [{ role: 'system', content: systemPrompt() }];
    J.S.history.slice(-11, -1).forEach((h) => msgs.push({ role: h.r === 'u' ? 'user' : 'assistant', content: String(h.t).slice(0, 400) }));
    msgs.push({ role: 'user', content: text });
    const raw = await chat(msgs, hooks);
    const j = extractJson(raw);
    if (!j) return { say: String(raw).trim(), actions: [] };
    const actions = Array.isArray(j.do) ? j.do.filter((x) => x && x.tool) : [];
    return { say: typeof j.say === 'string' ? j.say : '', actions };
  }

  /** one-off text generation (income texts etc.) */
  async function plain(system, user) {
    const raw = await chat([{ role: 'system', content: system }, { role: 'user', content: user }], { maxTokens: 600 });
    return String(raw).trim();
  }

  async function listModels() {
    const s = S();
    const base = (s.baseUrl || '').replace(/\/+$/, '');
    const r = await J.http.request({ url: base + '/models', headers: { Authorization: 'Bearer ' + s.apiKey }, timeout: 20000 });
    if (r.status < 200 || r.status >= 300) throw httpError(r);
    const j = JSON.parse(r.text);
    const arr = Array.isArray(j) ? j : (j.data || j.models || []);
    return arr.map((m) => String(m.id || m.name || m).replace(/^models\//, '')).filter(Boolean);
  }

  function pickModel(ids) {
    const prefs = [/gemini-[\d.]+-flash(?!.*(lite|image|tts|preview))/i, /gemini.*flash/i, /llama-3\.3-70b/i, /llama-?3.*70b/i, /gpt-4o-mini/i, /deepseek-chat/i, /qwen.*(72|32)b/i, /llama/i, /gpt/i];
    for (const re of prefs) { const hit = ids.find((x) => re.test(x)); if (hit) return hit; }
    return ids[0] || '';
  }

  async function test() {
    const out = await chat([{ role: 'user', content: 'فقط یک کلمه بگو: سلام' }], { maxTokens: 20 });
    return String(out).trim().slice(0, 60);
  }

  // ---- operator mode: do a multi-step task on the screen -----------------------------------
  const OP_SYS = 'تو یک اپراتور گوشی اندرویدی هستی و باید هدف کاربر رو قدم‌به‌قدم روی صفحه انجام بدی. در هر مرحله فقط یک JSON بده:\n' +
    '{"say":"توضیح خیلی کوتاه فارسی","tool":"screen_click|screen_type|screen_scroll|system|open_app|done|ask","args":{}}\n' +
    'screen_click{index:عدد ردیف از لیست صفحه}، screen_type{text}، screen_scroll{dir:up|down}، system{action:back|home|recents|notifications}، open_app{name}. ' +
    'وقتی هدف انجام شد tool=done. اگه اطلاعات لازمه (مثلاً رمز، مبلغ، تایید) یا مطمئن نیستی tool=ask بزن و سؤالت رو بنویس. ' +
    'هیچ‌وقت پرداخت، خرید، انتقال پول، حذف حساب یا ورود رمز رو انجام نده؛ در این موارد ask بزن.';

  async function operate(goal, hooks) {
    hooks = hooks || {};
    if (kind() !== 'openai') return { ok: false, say: 'حالت «انجام کار روی صفحه» به یه مغز سریع آنلاین نیاز داره؛ از تنظیمات وصلش کن.' };
    const hist = [];
    const allowed = new Set(['screen_click', 'screen_type', 'screen_scroll', 'system', 'open_app']);
    for (let step = 1; step <= 12; step++) {
      if (hooks.stopped && hooks.stopped()) return { ok: true, say: 'متوقف شد.' };
      const scr = await J.tools.run.screen_read();
      if (!scr.ok) return scr;
      const nodes = (scr.data.nodes || []).filter((n) => n.t || n.c || n.e).slice(0, 70);
      const lines = nodes.map((n) => n.i + '|' + (n.p ? '(رمز)' : (n.t || '')) + '|' + (n.e ? 'edit' : n.c ? 'btn' : 'text'));
      const user = 'هدف: ' + goal + '\nبرنامهٔ فعلی: ' + scr.data.pkg + '\nقدم‌های قبلی:\n' + (hist.slice(-6).join('\n') || '(هیچی)') + '\nصفحه (ردیف|متن|نوع):\n' + lines.join('\n');
      let j;
      try { j = extractJson(await chat([{ role: 'system', content: OP_SYS }, { role: 'user', content: user }], { maxTokens: 300 })); } catch (e) { return { ok: false, say: explain(e) }; }
      if (!j || !j.tool) return { ok: false, say: 'نتونستم تصمیم بگیرم قدم بعدی چیه.' };
      if (hooks.onStep) hooks.onStep((j.say || j.tool) + ' (' + J.faDigits(step) + ')');
      if (j.tool === 'done') return { ok: true, say: j.say || 'انجام شد ✅' };
      if (j.tool === 'ask') return { ok: true, say: j.say || 'اینجا به کمک تو نیاز دارم.', asked: true };
      if (!allowed.has(j.tool)) return { ok: false, say: 'یه ابزار نامعتبر خواست: ' + j.tool };
      const args = Object.assign({}, j.args || {});
      if (j.tool === 'open_app' && !args.name) args.name = args.app;
      const res = await J.tools.act(j.tool, args, { confirmed: false });
      hist.push(step + ': ' + j.tool + ' ' + JSON.stringify(args) + ' -> ' + (res.ok ? 'ok' : 'fail'));
      if (!res.ok && /پرداخت|انتقال/.test(res.say || '')) return { ok: true, say: res.say };
      await J.sleep(1300);
    }
    return { ok: false, say: 'بعد از ۱۲ قدم به نتیجه نرسیدم. می‌خوای ادامه بدم؟' };
  }

  J.brain = { kind, ask, plain, test, listModels, pickModel, operate, explain, configured: () => kind() !== 'none', freeWaitSeconds: () => Math.max(0, Math.ceil((free.nextAt - Date.now()) / 1000)) };
})();
