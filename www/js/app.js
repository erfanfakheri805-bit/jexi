/* Jexi - the user interface */
(function () {
  'use strict';
  const J = window.J;
  const $ = (id) => document.getElementById(id);
  const esc = J.esc;
  const fa = J.faDigits;
  const I = () => J.income;

  // ------------------------------------------------------------------ toast & modal
  let toastT;
  J.toast = function (msg, ms) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.add('on');
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove('on'), ms || 3200);
  };
  function openModal(html, onMount) {
    const m = $('modal');
    m.innerHTML = '<div class="sheet">' + html + '</div>';
    m.hidden = false;
    m.onclick = (e) => { if (e.target === m) closeModal(); };
    if (onMount) onMount(m.firstChild);
  }
  function closeModal() { const m = $('modal'); m.hidden = true; m.innerHTML = ''; }
  const btn = (text, cls) => { const b = document.createElement('button'); b.className = cls || 'btn'; b.textContent = text; return b; };

  // ------------------------------------------------------------------ face
  const MOUTH = { smile: 'M78 124 Q110 146 142 124', flat: 'M84 130 L136 130', open: 'M84 120 Q110 158 136 120 Z', sad: 'M80 138 Q110 116 140 138', o: 'M100 128 a10 10 0 1 0 20 0 a10 10 0 1 0 -20 0' };
  function setFace(state) {
    const f = $('face');
    f.setAttribute('class', 'face ' + state);
    const shape = { idle: 'smile', listening: 'o', thinking: 'flat', speaking: 'open', happy: 'smile', sad: 'sad' }[state] || 'smile';
    $('mouth').setAttribute('d', MOUTH[shape]);
    $('stateText').textContent = { listening: 'دارم گوش می‌دم…', thinking: 'دارم فکر می‌کنم…' }[state] || '';
  }

  // ------------------------------------------------------------------ chat
  const chat = $('chat');
  function scrollDown() { requestAnimationFrame(() => { chat.scrollTop = chat.scrollHeight; }); }
  function addMsg(role, text, o) {
    o = o || {};
    const wrap = document.createElement('div');
    wrap.className = 'msg ' + role + (o.ok === false ? ' err' : '');
    const b = document.createElement('div');
    b.className = 'bubble';
    b.textContent = text;
    wrap.appendChild(b);
    chat.appendChild(wrap);
    scrollDown();
    if (!o.noSave && text) { J.S.history.push({ r: role, t: text, ts: Date.now() }); J.save(); }
    return wrap;
  }

  let turn = null;
  let typingEl = null;
  const io = {
    say(text, o) {
      o = o || {};
      addMsg('a', text, o);
      if (!o.silent) { if (turn) turn.push(text); else J.voice.speak(text); }
    },
    confirm(c) {
      const wrap = addMsg('a', c.label, { noSave: true });
      if (turn) turn.push(c.label); else J.voice.speak(c.label);
      const row = document.createElement('div');
      row.className = 'actions';
      const yes = btn('✔ بله', 'btn primary small');
      const no = btn('✖ نه', 'btn small');
      row.appendChild(yes); row.appendChild(no);
      wrap.appendChild(row);
      let closed = false;
      const done = () => { if (!closed) { closed = true; row.remove(); } };
      yes.onclick = () => { done(); c.yes(); };
      no.onclick = () => { done(); c.no(); };
      scrollDown();
      return { close: done };
    },
    choices(c) {
      if (c.prompt) { addMsg('a', c.prompt, { noSave: true }); if (turn) turn.push(c.prompt); }
      const wrap = document.createElement('div');
      wrap.className = 'msg a';
      const row = document.createElement('div');
      row.className = 'actions';
      c.items.forEach((it) => {
        const b = btn(it.label, 'btn small');
        b.onclick = async () => { wrap.remove(); try { await it.run(); } catch (e) { J.logErr('choice', e); } };
        row.appendChild(b);
      });
      wrap.appendChild(row);
      chat.appendChild(wrap);
      scrollDown();
    },
    typing(on) {
      if (on) {
        if (!typingEl) {
          typingEl = document.createElement('div');
          typingEl.className = 'msg a typing';
          typingEl.innerHTML = '<div class="bubble"><i></i><i></i><i></i></div>';
          chat.appendChild(typingEl);
          scrollDown();
        }
      } else if (typingEl) { typingEl.remove(); typingEl = null; }
    },
    status(t) { $('statusText').textContent = t || ''; $('stopBtn').hidden = !(J.engine && J.engine.isOperating()); },
    gotoTab(n) { showView(n); },
    stop() { J.voice.stopListening(); J.voice.stopSpeaking(); handsFree = false; setFace('idle'); $('micBtn').classList.remove('on'); },
    refreshNames() { applyNames(); },
  };

  let busy = false;
  let handsFree = false;
  async function send(text, fromVoice) {
    text = String(text || '').trim();
    if (!text) return;
    if (busy) { J.toast('یه لحظه، دارم کار قبلی رو تموم می‌کنم'); return; }
    busy = true;
    addMsg('u', text);
    $('msg').value = '';
    setFace('thinking');
    turn = [];
    try { await J.engine.handle(text, io); } catch (e) {
      J.logErr('handle', e);
      addMsg('a', 'ببخشید، یه خطا پیش اومد: ' + String((e && e.message) || e).slice(0, 140), { ok: false, noSave: true });
    }
    io.typing(false);
    const speech = turn.join(' . ');
    turn = null;
    busy = false;
    setFace('idle');
    if (speech) { try { await J.voice.speak(speech); } catch (e) { /* ignore */ } }
    if (handsFree && fromVoice) setTimeout(listenOnce, 500);
  }

  let silentRounds = 0;
  async function listenOnce() {
    if (J.voice.isListening()) { J.voice.stopListening(); return; }
    if (busy) return;
    setFace('listening');
    $('micBtn').classList.add('on');
    io.status('دارم گوش می‌دم…');
    const r = await J.voice.listen({ onPartial: (t) => { $('msg').value = t; } });
    $('micBtn').classList.remove('on');
    io.status('');
    if (r.text) { silentRounds = 0; await send(r.text, true); return; }
    setFace('idle');
    $('msg').value = '';
    if (r.nomatch) {
      silentRounds++;
      if (handsFree && silentRounds < 2) { setTimeout(listenOnce, 400); return; }
      J.toast('چیزی نشنیدم؛ دوباره امتحان کن');
    } else if (r.message) {
      addMsg('a', '🎤 ' + r.message, { noSave: true, ok: false });
    }
    handsFree = false;
  }

  // ------------------------------------------------------------------ names, chips, tabs
  function applyNames() {
    $('aiName').textContent = J.S.profile.aiName || 'جکسی';
    document.title = J.S.profile.aiName || 'جکسی';
  }
  function buildChips() {
    const items = [['🔦 چراغ قوه', 'چراغ قوه رو روشن کن'], ['🎯 ماموریت امروز', 'ماموریت امروز'], ['📅 برنامه امروز', 'برنامه امروز'], ['🔔 اعلان‌هام', 'اعلان هام رو بخون'], ['⛅ هوا', 'هوا چطوره'], ['⏰ آلارم', 'یه آلارم بذار'], ['😄 جوک', 'یه جوک بگو'], ['❓ چی بلدی؟', 'چیکار میتونی بکنی']];
    const c = $('chips');
    c.innerHTML = '';
    items.forEach(([label, text]) => {
      const b = document.createElement('button');
      b.className = 'chip';
      b.textContent = label;
      b.onclick = () => send(text);
      c.appendChild(b);
    });
  }
  function showView(name) {
    ['chat', 'missions', 'abilities', 'settings'].forEach((v) => $('v-' + v).classList.toggle('on', v === name));
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.v === name));
    if (name === 'missions') renderMissions();
    if (name === 'abilities') renderAbilities();
    if (name === 'settings') renderSettings();
    if (name === 'chat') scrollDown();
  }

  // ------------------------------------------------------------------ missions (income lab, tasks)
  const card = (inner) => '<div class="card">' + inner + '</div>';
  function renderMissions() {
    const inc = J.S.income;
    const m = I().mission();
    const rep = I().report();
    let h = '';
    if (!m) {
      h += card('<h3>🎯 ماموریت امروز</h3><p class="big">هنوز مسیر درآمدی انتخاب نکردی. پروفایلت رو بساز (یه دقیقه) تا بهترین مسیرها رو بر اساس مهارت و وقتت پیشنهاد بدم.</p><div class="btns"><button class="btn primary" data-act="inc-profile">ساخت پروفایل</button></div>');
    } else if (m.done) {
      h += card('<h3>🏁 مسیر «' + esc(m.path.title) + '» کامل شد</h3><p>آفرین! حالا قیمتت رو ببر بالا یا یه مسیر دیگه رو شروع کن.</p><div class="btns"><button class="btn primary" data-act="inc-paths">دیدن مسیرها</button></div>');
    } else {
      h += card('<h3>🎯 ماموریت امروز · قدم ' + fa(m.idx + 1) + ' از ' + fa(m.total) + '</h3><p class="note">' + m.path.icon + ' مسیر: ' + esc(m.path.title) + (inc.streak.count > 1 ? ' · 🔥 ' + fa(inc.streak.count) + ' روز پشت‌سرهم' : '') + '</p><p class="big">' + esc(m.text) + '</p>' + (m.doneToday ? '<p class="note">✅ امروز یه قدم رو انجام دادی؛ می‌تونی همین الان بعدی رو هم بزنی.</p>' : '') + '<div class="bar"><i style="width:' + Math.round((m.idx / m.total) * 100) + '%"></i></div><div class="btns"><button class="btn primary" data-act="inc-done">✔ انجام شد</button><button class="btn" data-act="inc-ask">کمکم کن انجامش بدم</button></div>');
    }
    h += card('<h3>💰 درآمد من</h3><p class="big">این ماه: <b>' + J.fmtNum(rep.month) + '</b> تومان · این هفته: ' + J.fmtNum(rep.week) + '</p>' + (rep.goal ? '<div class="bar"><i style="width:' + rep.pct + '%"></i></div><p class="note">' + fa(rep.pct) + '٪ از هدف ' + J.fmtNum(rep.goal) + ' تومان</p>' : '<p class="note">هدف ماهانه نذاشتی. توی «پروفایل» می‌تونی بذاری.</p>') + (rep.last.length ? '<div>' + rep.last.map((e) => '<div class="row"><div class="grow"><div class="t">' + J.fmtNum(e.amount) + ' تومان</div><div class="d">' + esc(e.note || '') + ' ' + fa(J.fmtDateFa(new Date(e.t))) + '</div></div></div>').join('') + '</div>' : '') + '<div class="btns"><button class="btn primary" data-act="inc-log">+ ثبت درآمد</button><button class="btn" data-act="inc-profile">پروفایل و هدف</button></div>');

    const tasks = J.S.tasks;
    h += card('<h3>✅ کارهای من</h3>' + (tasks.length ? tasks.slice(-12).map((t) => '<div class="row"><button class="switch ' + (t.done ? 'on' : '') + '" data-act="task-toggle:' + t.id + '" aria-label="انجام شد"></button><div class="grow"><div class="t" style="' + (t.done ? 'text-decoration:line-through;opacity:.55' : '') + '">' + esc(t.text) + '</div></div><button class="btn small" data-act="task-del:' + t.id + '">حذف</button></div>').join('') : '<p>هنوز کاری ننوشتی.</p>') + '<div class="field"><input id="newTask" placeholder="کار جدید… (یا بگو: «به کارهام اضافه کن …»)"></div><button class="btn primary" data-act="task-add">+ اضافه کن</button>');

    h += card('<h3>✍️ نویسندهٔ متن‌های کسب‌وکار</h3><p>پیام پیشنهاد کار، آگهی، کپشن و پیام پیگیری رو در چند ثانیه آماده می‌کنم.</p><div class="chips"><button class="tag" data-act="gen:proposal">پیشنهاد کار</button><button class="tag" data-act="gen:ad">آگهی</button><button class="tag" data-act="gen:caption">کپشن</button><button class="tag" data-act="gen:followup">پیگیری مشتری</button></div>');

    const rec = I().recommend().slice(0, 4);
    h += card('<h3>🧭 مسیرهای پیشنهادی برای تو</h3>' + rec.map((x) => '<div class="row"><div style="font-size:26px">' + x.path.icon + '</div><div class="grow"><div class="t">' + esc(x.path.title) + '</div><div class="d">تناسب ' + fa(x.pct) + '٪ · اولین درآمد معمولاً ' + x.path.first + '</div></div><button class="btn small" data-act="inc-path:' + x.path.id + '">جزئیات</button></div>').join('') + '<div class="btns"><button class="btn" data-act="inc-paths">همهٔ مسیرها</button></div>');
    h += '<p class="note" style="padding:4px 8px">' + esc(I().WARN) + '</p>';
    $('v-missions').innerHTML = h;
  }

  function modalProfile() {
    const pr = J.S.income.profile;
    const sel = new Set(pr.skills || []);
    openModal('<h2>پروفایل درآمدی</h2><div class="note">مهارت‌هات رو انتخاب کن (هرچی بیشتر، پیشنهادها دقیق‌تر):</div><div class="chips" id="pfSkills">' + I().SKILLS.map((s) => '<button class="tag ' + (sel.has(s.id) ? 'on' : '') + '" data-id="' + s.id + '">' + esc(s.t) + '</button>').join('') + '</div>' +
      '<div class="field"><label>روزی چند ساعت می‌تونی وقت بذاری؟</label><select id="pfHours">' + [1, 2, 4, 6].map((n) => '<option value="' + n + '"' + (pr.hours === n ? ' selected' : '') + '>' + fa(n) + (n === 6 ? ' ساعت یا بیشتر' : ' ساعت') + '</option>').join('') + '</select></div>' +
      '<div class="field"><label>کامپیوتر یا لپ‌تاپ داری؟</label><select id="pfLaptop"><option value="0"' + (pr.laptop ? '' : ' selected') + '>نه، فقط گوشی</option><option value="1"' + (pr.laptop ? ' selected' : '') + '>بله</option></select></div>' +
      '<div class="field"><label>هدف درآمد ماهانه (تومان) — اختیاری</label><input id="pfGoal" inputmode="numeric" placeholder="مثلاً ۵۰۰۰۰۰۰" value="' + (pr.goal ? esc(String(pr.goal)) : '') + '"></div>' +
      '<div class="btns"><button class="btn primary" id="pfSave">ذخیره و دیدن مسیرها</button><button class="btn" id="pfCancel">بستن</button></div>', (sheet) => {
      sheet.querySelector('#pfSkills').onclick = (e) => { const t = e.target.closest('.tag'); if (!t) return; t.classList.toggle('on'); if (sel.has(t.dataset.id)) sel.delete(t.dataset.id); else sel.add(t.dataset.id); };
      sheet.querySelector('#pfCancel').onclick = closeModal;
      sheet.querySelector('#pfSave').onclick = () => {
        pr.skills = Array.from(sel);
        pr.hours = parseInt(sheet.querySelector('#pfHours').value, 10) || 1;
        pr.laptop = sheet.querySelector('#pfLaptop').value === '1';
        pr.goal = parseInt(J.enDigits(sheet.querySelector('#pfGoal').value).replace(/[^\d]/g, ''), 10) || 0;
        J.save(); closeModal(); renderMissions();
        const top = I().recommend()[0];
        J.toast('بهترین گزینه برای تو: ' + top.path.title);
      };
    });
  }

  function modalPath(id) {
    const p = I().pathById(id);
    if (!p) return;
    const chosen = J.S.income.chosen === id;
    openModal('<h2>' + p.icon + ' ' + esc(p.title) + '</h2><p class="note">' + esc(p.blurb) + '</p><p class="note">اولین درآمد معمولاً: ' + p.first + ' · نیاز به سرمایه: ' + (p.cost === 0 ? 'ندارد' : 'کم') + ' · حداقل وقت روزانه: ' + fa(p.minHours) + ' ساعت</p><div class="card">' + p.steps.map((s, i) => '<div class="row"><div class="badge">' + fa(i + 1) + '</div><div class="grow">' + esc(s) + '</div></div>').join('') + '</div><p class="note">این‌ها قدم‌های واقعی‌ان نه معجزه؛ درآمد به تلاش و مداومت تو بستگی داره و تضمینی نیست.</p><div class="btns"><button class="btn primary" id="pChoose">' + (chosen ? 'این مسیر فعلیه ✔' : 'این مسیر رو انتخاب می‌کنم') + '</button><button class="btn" id="pClose">بستن</button></div>', (sheet) => {
      sheet.querySelector('#pClose').onclick = closeModal;
      sheet.querySelector('#pChoose').onclick = () => { I().choose(id); closeModal(); renderMissions(); J.toast('انتخاب شد! ماموریت امروز آماده‌ست 🎯'); };
    });
  }

  function modalPaths() {
    openModal('<h2>همهٔ مسیرها</h2>' + I().recommend().map((x) => '<div class="row"><div style="font-size:26px">' + x.path.icon + '</div><div class="grow"><div class="t">' + esc(x.path.title) + '</div><div class="d">تناسب ' + fa(x.pct) + '٪ · ' + esc(x.path.blurb) + '</div></div><button class="btn small" data-p="' + x.path.id + '">باز کن</button></div>').join('') + '<div class="btns"><button class="btn" id="pClose">بستن</button></div>', (sheet) => {
      sheet.querySelector('#pClose').onclick = closeModal;
      sheet.onclick = (e) => { const b = e.target.closest('[data-p]'); if (b) modalPath(b.dataset.p); };
    });
  }

  function modalLog() {
    openModal('<h2>ثبت درآمد</h2><div class="field"><label>مبلغ (تومان)</label><input id="lgAmt" inputmode="numeric" placeholder="مثلاً ۵۰۰۰۰۰"></div><div class="field"><label>بابت (اختیاری)</label><input id="lgNote" placeholder="مثلاً ترجمهٔ مقاله"></div><div class="btns"><button class="btn primary" id="lgSave">ثبت</button><button class="btn" id="lgCancel">بستن</button></div>', (sheet) => {
      sheet.querySelector('#lgCancel').onclick = closeModal;
      sheet.querySelector('#lgSave').onclick = () => {
        const amt = parseInt(J.enDigits(sheet.querySelector('#lgAmt').value).replace(/[^\d]/g, ''), 10);
        if (!amt) { J.toast('مبلغ رو درست وارد کن'); return; }
        I().logIncome(amt, sheet.querySelector('#lgNote').value.trim());
        closeModal(); renderMissions(); J.toast('ثبت شد 💰');
      };
    });
  }

  function modalGen(kind) {
    const titles = { proposal: 'پیام پیشنهاد کار', ad: 'متن آگهی', caption: 'کپشن اینستاگرام', followup: 'پیام پیگیری مشتری' };
    openModal('<h2>' + titles[kind] + '</h2>' + (kind === 'followup' ? '' : '<div class="field"><label>چه خدمتی می‌دی؟</label><input id="gService" placeholder="مثلاً ترجمهٔ انگلیسی به فارسی"></div><div class="field"><label>قیمت (اختیاری)</label><input id="gPrice" placeholder="مثلاً هر صفحه ۱۵۰ هزار تومان"></div><div class="field"><label>تجربه (اختیاری)</label><input id="gExp" placeholder="مثلاً ۳ سال"></div><div class="field"><label>راه تماس (اختیاری)</label><input id="gContact" placeholder="مثلاً پیام خصوصی یا آیدی"></div>') +
      '<div class="field"><label>متن آماده</label><textarea id="gOut" readonly></textarea></div><div class="btns"><button class="btn primary" id="gMake">بساز</button><button class="btn" id="gCopy">کپی</button>' + (J.brain.configured() ? '<button class="btn" id="gAi">✨ بهترش کن با هوش مصنوعی</button>' : '') + '<button class="btn" id="gClose">بستن</button></div>', (sheet) => {
      const val = (id) => { const e = sheet.querySelector(id); return e ? e.value.trim() : ''; };
      const make = () => { sheet.querySelector('#gOut').value = I().gen(kind, { service: val('#gService'), price: val('#gPrice'), exp: val('#gExp'), contact: val('#gContact'), name: J.S.profile.userName }); };
      sheet.querySelector('#gMake').onclick = make;
      sheet.querySelector('#gClose').onclick = closeModal;
      sheet.querySelector('#gCopy').onclick = () => { J.native.call('copyText', { text: sheet.querySelector('#gOut').value }).then(() => J.toast('کپی شد 📋')).catch(() => J.toast('کپی نشد')); };
      const ai = sheet.querySelector('#gAi');
      if (ai) ai.onclick = async () => {
        const src = sheet.querySelector('#gOut').value || (make(), sheet.querySelector('#gOut').value);
        ai.disabled = true; ai.textContent = 'دارم می‌نویسم…';
        try { sheet.querySelector('#gOut').value = await J.brain.plain('تو یک کپی‌رایتر فارسی هستی. متن زیر رو طبیعی‌تر، کوتاه‌تر و متقاعدکننده‌تر بازنویسی کن بدون اینکه ادعای دروغ یا اغراق اضافه کنی. فقط خود متن رو بده.', src); } catch (e) { J.toast(J.brain.explain(e)); }
        ai.disabled = false; ai.textContent = '✨ بهترش کن با هوش مصنوعی';
      };
      make();
    });
  }

  // ------------------------------------------------------------------ abilities
  const PERM_LABEL = { mic: 'میکروفون', contacts: 'مخاطبین', call: 'تماس مستقیم', sms: 'ارسال پیامک', location: 'موقعیت' };
  async function renderAbilities() {
    const el = $('v-abilities');
    el.innerHTML = card('<p>در حال بررسی…</p>');
    let info = {}, perms = {}, ln = null;
    try { info = await J.native.call('getDeviceInfo'); } catch (e) { /* browser */ }
    try { perms = await J.native.call('checkPermissions'); } catch (e) { /* browser */ }
    try { const L = J.native.ln(); if (L) ln = (await L.checkPermissions()).display; } catch (e) { /* ignore */ }
    const row = (ico, t, d, state, act) => '<div class="row"><div style="font-size:24px">' + ico + '</div><div class="grow"><div class="t">' + t + '</div><div class="d">' + d + '</div></div>' +
      (state === true ? '<span class="badge ok">فعال</span>' : act ? '<button class="btn small primary" data-act="' + act + '">فعال کن</button>' : '<span class="badge">—</span>') + '</div>';
    let h = card('<h3>🧰 توانایی‌های من</h3><p>هر چیزی که اینجا فعال کنی، می‌تونم برات انجام بدم. هیچ‌چیز بدون اجازهٔ خودت فعال نمی‌شه.</p>' +
      row('🎤', 'میکروفون', 'برای حرف زدن با من', perms.mic === 'granted', 'perm:mic') +
      row('👥', 'مخاطبین', 'برای «به مامان زنگ بزن»', perms.contacts === 'granted', 'perm:contacts') +
      row('📞', 'تماس مستقیم', 'بدون باز شدن شماره‌گیر (قبلش ازت می‌پرسم)', perms.call === 'granted', 'perm:call') +
      row('✉️', 'ارسال پیامک', 'با تأیید خودت', perms.sms === 'granted', 'perm:sms') +
      row('📍', 'موقعیت تقریبی', 'برای هواشناسی دقیق', perms.location === 'granted', 'perm:location') +
      row('🔔', 'اعلان‌ها', 'برای یادآوری‌ها', ln === 'granted', 'perm:notif'));
    h += card('<h3>🔐 دسترسی‌های ویژهٔ اندروید</h3><p>این‌ها رو فقط خودت می‌تونی از تنظیمات سیستم روشن کنی.</p>' +
      row('📲', 'خواندن اعلان‌ها', 'خلاصهٔ پیام‌های رسیده', info.notifListener === true, 'open:notifaccess') +
      row('🖐️', 'کنترل صفحه (دسترسی‌پذیری)', 'زدن دکمه‌ها، تایپ، اسکرول، برگشت و صفحهٔ اصلی', info.a11y === true, 'open:accessibility') +
      row('🔋', 'بدون محدودیت باتری', 'تا اندروید منو توی پس‌زمینه نبنده', null, 'open:battopt') +
      '<p class="note">اگه گزینه‌های بالا خاکستری یا غیرقابل‌روشن بودن: چون برنامه رو از فایل نصب کردی، اندروید اول باید «تنظیمات محدودشده» رو آزاد کنه. برو: اطلاعات برنامه ← منوی ⋮ بالا ← «اجازهٔ تنظیمات محدودشده».</p><div class="btns"><button class="btn" data-act="open:appinfo">باز کردن اطلاعات برنامه</button></div>');
    h += card('<h3>🔊 صدا و گفتار</h3>' +
      row('🗣️', 'صدای فارسی (برای حرف زدن من)', info.ttsFa ? 'آماده است' : 'روی گوشی موتور صدای فارسی نصب نیست؛ فعلاً می‌نویسم. یه موتور «تبدیل متن به گفتار فارسی» نصب و در تنظیمات صدا فعالش کن.', info.ttsFa === true, 'open:tts') +
      row('🎧', 'تشخیص گفتار آفلاین', info.voskModel ? 'مدل فارسی داخل برنامه هست و بدون اینترنت کار می‌کنه' : 'مدل آفلاین داخل این بیلد نیست؛ از تشخیص گفتار خود گوشی استفاده می‌شه', info.voskModel === true, null) +
      row('🎙️', 'تشخیص گفتار گوشی', info.sttSystem ? 'موجوده' : 'پیدا نشد', info.sttSystem === true, null));
    h += card('<h3>🤖 حالت اپراتور</h3><p>یه کار چندمرحله‌ای رو روی صفحه بهم بسپار (مثلاً «توی تلگرام به سارا بنویس سلام»). به مغز آنلاین سریع و «کنترل صفحه» نیاز داره و قبل از شروع ازت می‌پرسه. پرداخت و انتقال پول رو هیچ‌وقت انجام نمی‌دم.</p><div class="field"><input id="opGoal" placeholder="کاری که می‌خوای انجام بدم…"></div><button class="btn primary" data-act="operate">شروع کن</button>');
    h += card('<h3>💬 چی می‌تونی بهم بگی؟</h3><p class="big" style="white-space:pre-wrap">' + esc(J.helpText()) + '</p>');
    el.innerHTML = h;
  }

  // ------------------------------------------------------------------ settings
  const PRESETS = {
    gemini: { url: 'https://generativelanguage.googleapis.com/v1beta/openai', key: 'https://aistudio.google.com/apikey' },
    groq: { url: 'https://api.groq.com/openai/v1', key: 'https://console.groq.com/keys' },
    openrouter: { url: 'https://openrouter.ai/api/v1', key: 'https://openrouter.ai/keys' },
  };
  const sw = (key, on) => '<button class="switch ' + (on ? 'on' : '') + '" data-sw="' + key + '" aria-label="تغییر"></button>';

  function renderSettings() {
    const s = J.S.settings, p = J.S.profile;
    const kind = s.provider;
    let h = card('<h3>👤 درباره‌ی ما</h3>' +
      '<div class="field"><label>اسم تو</label><input id="stUser" value="' + esc(p.userName) + '" placeholder="مثلاً علی"></div>' +
      '<div class="field"><label>اسم من</label><input id="stAi" value="' + esc(p.aiName) + '"></div>' +
      '<div class="field"><label>لحن من</label><select id="stTone"><option value="friend"' + (p.tone === 'friend' ? ' selected' : '') + '>دوستانه و گرم</option><option value="roast"' + (p.tone === 'roast' ? ' selected' : '') + '>شوخ و تیکه‌انداز (مثل جکسی فیلم 😏)</option><option value="pro"' + (p.tone === 'pro' ? ' selected' : '') + '>رسمی و جدی</option></select></div>');
    h += card('<h3>🧠 مغز هوشمند</h3>' +
      '<p class="note">دستورهای گوشی (زنگ، پیامک، آلارم، یادآوری، برنامه‌ها، …) بدون هیچ مغز آنلاینی کار می‌کنن. برای گپ آزاد، پاسخ به هر سؤال، «حالت اپراتور» و بازنویسی متن‌ها یه مغز آنلاین لازمه.</p>' +
      '<div class="field"><label>نوع مغز</label><select id="brKind"><option value="none"' + (kind === 'none' ? ' selected' : '') + '>بدون مغز آنلاین (فقط دستورهای گوشی)</option><option value="free"' + (kind === 'free' ? ' selected' : '') + '>رایگان بدون کلید (کند: هر ۴۸ ثانیه یک پیام، حدود ۱۰۰ پیام در روز)</option><option value="openai"' + (kind === 'openai' ? ' selected' : '') + '>سرویس با کلید (سریع و باهوش‌تر — کلیدش رایگانه)</option></select></div>' +
      '<div id="brBox" ' + (kind === 'openai' ? '' : 'hidden') + '>' +
      '<p class="note">یکی از این‌ها رو انتخاب کن، «گرفتن کلید رایگان» رو بزن، کلید رو اینجا بچسبون و «دریافت مدل‌ها» و «تست» رو بزن. سقف رایگانشون برای استفادهٔ شخصی معمولاً کافیه ولی ممکنه تغییر کنه. بعضی سرویس‌ها از بعضی کشورها بدون فیلترشکن کار نمی‌کنن.</p>' +
      '<div class="chips"><button class="tag" data-preset="gemini">Gemini</button><button class="tag" data-preset="groq">Groq</button><button class="tag" data-preset="openrouter">OpenRouter</button></div>' +
      '<div class="field"><label>آدرس سرویس</label><input id="brUrl" class="mono" value="' + esc(s.baseUrl) + '" placeholder="https://…/v1"></div>' +
      '<div class="field"><label>کلید</label><input id="brKey" class="mono" type="password" value="' + esc(s.apiKey) + '" placeholder="کلید رو اینجا بچسبون"></div>' +
      '<div class="field"><label>مدل</label><input id="brModel" class="mono" list="brModels" value="' + esc(s.model) + '"><datalist id="brModels"></datalist></div>' +
      '<div class="btns"><button class="btn" id="brGetKey">گرفتن کلید رایگان</button><button class="btn" id="brList">دریافت مدل‌ها</button><button class="btn primary" id="brTest">تست اتصال</button></div></div>');
    h += card('<h3>🎤 صدا</h3>' +
      '<div class="row"><div class="grow"><div class="t">جواب‌ها رو با صدا بگو</div><div class="d">نیاز به موتور صدای فارسی روی گوشی</div></div>' + sw('speak', s.speak) + '</div>' +
      '<div class="row"><div class="grow"><div class="t">حالت دست‌آزاد</div><div class="d">بعد از هر جواب، دوباره گوش می‌دم تا بگی «بس کن»</div></div>' + sw('handsFree', s.handsFree) + '</div>' +
      '<div class="field"><label>موتور تشخیص گفتار</label><select id="stStt"><option value="auto"' + (s.stt === 'auto' ? ' selected' : '') + '>خودکار (اول گوشی، بعد آفلاین)</option><option value="system"' + (s.stt === 'system' ? ' selected' : '') + '>فقط تشخیص گفتار گوشی</option><option value="vosk"' + (s.stt === 'vosk' ? ' selected' : '') + '>فقط آفلاین (بدون اینترنت)</option></select></div>' +
      '<div class="field"><label>سرعت صحبت من</label><input id="stRate" type="range" min="0.7" max="1.4" step="0.05" value="' + (s.speechRate || 1) + '"></div><button class="btn small" id="stTestVoice">آزمایش صدا</button>');
    h += card('<h3>🛡️ امنیت</h3>' +
      '<div class="row"><div class="grow"><div class="t">قبل از تماس و پیامک ازم بپرس</div><div class="d">پیشنهاد می‌کنم همیشه روشن باشه</div></div>' + sw('confirm', s.confirm) + '</div>' +
      '<div class="row"><div class="grow"><div class="t">اعلان دائمی «گوش‌به‌زنگم»</div><div class="d">با یه لمس روی اعلان، برنامه باز می‌شه و گوش می‌دم</div></div>' + sw('persistentNotif', s.persistentNotif) + '</div>');
    const errs = J.S.errors.slice(-6).reverse();
    h += card('<h3>💾 داده‌ها</h3><p class="note">همهٔ حافظه، یادداشت‌ها و تنظیمات فقط روی همین گوشی‌ه. فقط متن گفتگوهایی که به مغز آنلاین می‌فرستی از گوشی بیرون می‌ره.</p><div class="btns"><button class="btn" id="dtExport">کپی پشتیبان</button><button class="btn" id="dtImport">بازیابی پشتیبان</button><button class="btn warn" id="dtReset">پاک کردن همه‌چیز</button></div>' +
      '<div class="sec">عیب‌یابی</div><p class="note">نسخه ۱٫۰ · ' + (J.native.available() ? 'اتصال به بخش اندرویدی برقراره' : 'بخش اندرویدی در دسترس نیست (نسخهٔ مرورگر)') + '</p>' + (errs.length ? '<div class="mono note">' + errs.map((e) => esc(e.w + ': ' + e.m)).join('<br>') + '</div>' : '<p class="note">خطایی ثبت نشده ✅</p>'));
    const v = $('v-settings');
    v.innerHTML = h;
    bindSettings(v);
  }

  function bindSettings(v) {
    const s = J.S.settings, p = J.S.profile;
    const on = (id, ev, fn) => { const e = v.querySelector(id); if (e) e.addEventListener(ev, fn); };
    on('#stUser', 'change', (e) => { p.userName = e.target.value.trim(); J.save(); });
    on('#stAi', 'change', (e) => { p.aiName = e.target.value.trim() || 'جکسی'; J.save(); applyNames(); });
    on('#stTone', 'change', (e) => { p.tone = e.target.value; J.save(); });
    on('#brKind', 'change', (e) => { s.provider = e.target.value; J.save(); v.querySelector('#brBox').hidden = s.provider !== 'openai'; });
    on('#brUrl', 'change', (e) => { s.baseUrl = e.target.value.trim(); J.save(); });
    on('#brKey', 'change', (e) => { s.apiKey = e.target.value.trim(); J.save(); });
    on('#brModel', 'change', (e) => { s.model = e.target.value.trim(); J.save(); });
    on('#stStt', 'change', (e) => { s.stt = e.target.value; J.save(); });
    on('#stRate', 'change', (e) => { s.speechRate = parseFloat(e.target.value) || 1; J.save(); });
    on('#stTestVoice', 'click', () => J.voice.speak(J.tpl('سلام {u}! من {ai} هستم و صدام همینه.')));
    v.querySelectorAll('[data-sw]').forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.sw;
      s[k] = !s[k];
      b.classList.toggle('on', s[k]);
      J.save();
      if (k === 'persistentNotif') setPersistent(s[k]);
    }));
    v.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => {
      const pr = PRESETS[b.dataset.preset];
      s.provider = 'openai'; s.baseUrl = pr.url; s.model = ''; J.save();
      v.querySelector('#brUrl').value = pr.url; v.querySelector('#brModel').value = '';
      v.querySelector('#brKind').value = 'openai'; v.querySelector('#brBox').hidden = false;
      J.toast('آدرس تنظیم شد. حالا کلید رو بچسبون.');
    }));
    on('#brGetKey', 'click', () => {
      const hit = Object.keys(PRESETS).find((k) => s.baseUrl && s.baseUrl.indexOf(PRESETS[k].url.split('/')[2]) >= 0) || 'gemini';
      J.native.call('openUrl', { url: PRESETS[hit].key }).catch(() => J.toast('لینک باز نشد'));
    });
    on('#brList', 'click', async () => {
      try {
        const ids = await J.brain.listModels();
        v.querySelector('#brModels').innerHTML = ids.slice(0, 80).map((i) => '<option value="' + esc(i) + '">').join('');
        if (!s.model) { s.model = J.brain.pickModel(ids); v.querySelector('#brModel').value = s.model; J.save(); }
        J.toast(fa(ids.length) + ' مدل پیدا شد؛ «' + s.model + '» انتخاب شد.');
      } catch (e) { J.toast(J.brain.explain(e), 5000); }
    });
    on('#brTest', 'click', async () => {
      J.toast('دارم تست می‌کنم…');
      try { const r = await J.brain.test(); J.toast('وصل شد ✅ جواب: ' + r, 5000); } catch (e) { J.toast(J.brain.explain(e), 6000); }
    });
    on('#dtExport', 'click', () => J.native.call('copyText', { text: J.exportData() }).then(() => J.toast('پشتیبان کپی شد؛ جایی نگهش دار 📋')).catch(() => J.toast('کپی نشد')));
    on('#dtImport', 'click', () => openModal('<h2>بازیابی پشتیبان</h2><div class="field"><textarea id="impText" class="mono" placeholder="متن پشتیبان رو اینجا بچسبون"></textarea></div><div class="btns"><button class="btn primary" id="impGo">بازیابی</button><button class="btn" id="impX">بستن</button></div>', (sh) => {
      sh.querySelector('#impX').onclick = closeModal;
      sh.querySelector('#impGo').onclick = () => { try { J.importData(sh.querySelector('#impText').value); } catch (e) { J.toast('متن پشتیبان معتبر نیست'); } };
    }));
    on('#dtReset', 'click', () => openModal('<h2>مطمئنی؟</h2><p>همهٔ یادداشت‌ها، حافظه و تنظیمات پاک می‌شن و برنامه از اول شروع می‌کنه.</p><div class="btns"><button class="btn warn" id="rsGo">آره، پاک کن</button><button class="btn" id="rsX">نه</button></div>', (sh) => { sh.querySelector('#rsX').onclick = closeModal; sh.querySelector('#rsGo').onclick = () => J.resetAll(); }));
  }

  // ------------------------------------------------------------------ persistent notification
  async function setPersistent(on) {
    const LN = J.native.ln();
    if (!LN) return;
    try {
      if (on) {
        let p = await LN.checkPermissions();
        if (p.display !== 'granted') p = await LN.requestPermissions();
        if (p.display !== 'granted') { J.S.settings.persistentNotif = false; J.save(); J.toast('اجازهٔ اعلان لازمه'); return; }
        await LN.schedule({ notifications: [{ id: 7, title: J.S.profile.aiName || 'جکسی', body: 'گوش‌به‌زنگم — بزن تا باهام حرف بزنی 🎤', ongoing: true, autoCancel: false, schedule: { at: new Date(Date.now() + 1500) }, smallIcon: 'ic_stat_jexi', extra: { type: 'talk' } }] });
      } else {
        await LN.cancel({ notifications: [{ id: 7 }] });
      }
    } catch (e) { J.logErr('persistent', e); }
  }

  // ------------------------------------------------------------------ onboarding
  function onboarding() {
    let step = 1;
    const draw = () => {
      if (step === 1) {
        openModal('<h2>سلام! من جکسی‌ام 👋</h2><p class="note">دستیار شخصی و رفیق دیجیتال تو. فقط برای خودته؛ همه‌چیز روی همین گوشی می‌مونه.</p><div class="field"><label>اسمت چیه؟</label><input id="obUser" placeholder="مثلاً علی"></div><div class="field"><label>می‌خوای منو چی صدا کنی؟</label><input id="obAi" value="' + esc(J.S.profile.aiName) + '"></div><div class="field"><label>لحنم چطور باشه؟</label><select id="obTone"><option value="friend">دوستانه و گرم</option><option value="roast">شوخ و تیکه‌انداز (مثل جکسی فیلم 😏)</option><option value="pro">رسمی و جدی</option></select></div><div class="btns"><button class="btn primary" id="obNext">ادامه</button></div>', (sh) => {
          sh.querySelector('#obNext').onclick = () => {
            J.S.profile.userName = sh.querySelector('#obUser').value.trim();
            J.S.profile.aiName = sh.querySelector('#obAi').value.trim() || 'جکسی';
            J.S.profile.tone = sh.querySelector('#obTone').value;
            J.save(); applyNames(); step = 2; draw();
          };
        });
      } else if (step === 2) {
        openModal('<h2>چند تا اجازه لازمه</h2><p class="note">برای اینکه بتونم کارهات رو انجام بدم. هر کدوم رو نخوای، همون بخش کار نمی‌کنه و بعداً از تب «توانایی‌ها» می‌تونی فعالش کنی. هیچ‌چیز مخفیانه فعال نمی‌شه.</p><div class="card"><div class="row"><div class="grow"><div class="t">🎤 میکروفون</div><div class="d">حرف زدن با من</div></div></div><div class="row"><div class="grow"><div class="t">👥 مخاطبین</div><div class="d">زنگ و پیامک به اسم</div></div></div><div class="row"><div class="grow"><div class="t">📞 تماس و ✉️ پیامک</div><div class="d">همیشه قبلش ازت می‌پرسم</div></div></div><div class="row"><div class="grow"><div class="t">🔔 اعلان</div><div class="d">یادآوری‌ها</div></div></div></div><div class="btns"><button class="btn primary" id="obPerm">اجازه می‌دم</button><button class="btn" id="obSkip">بعداً</button></div>', (sh) => {
          sh.querySelector('#obSkip').onclick = () => { step = 3; draw(); };
          sh.querySelector('#obPerm').onclick = async () => {
            for (const a of ['mic', 'contacts', 'call', 'sms', 'location']) { try { await J.perm(a); } catch (e) { /* ignore */ } }
            try { const L = J.native.ln(); if (L) await L.requestPermissions(); } catch (e) { /* ignore */ }
            step = 3; draw();
          };
        });
      } else {
        openModal('<h2>مغز هوشمند 🧠</h2><p class="note">دستورهای گوشی همین الان بدون هیچ سرویسی کار می‌کنن. برای گپ آزاد و پاسخ به هر سؤال، یه مغز آنلاین لازمه. صادقانه بگم: مغز سریع و واقعاً هوشمند رایگان و بدون کلید وجود نداره؛ ولی گرفتن کلید رایگان فقط چند دقیقه طول می‌کشه و یه بار انجام می‌شه.</p><div class="btns"><button class="btn primary" id="obKey">وارد کردن کلید (پیشنهادی)</button><button class="btn" id="obFree">رایگان بی‌کلید (کند)</button><button class="btn" id="obNone">فعلاً نه</button></div>', (sh) => {
          const fin = (provider, go) => { J.S.settings.provider = provider; J.S.profile.onboarded = true; J.save(); closeModal(); J.engine.greeting(io); if (go) showView('settings'); };
          sh.querySelector('#obKey').onclick = () => fin('openai', true);
          sh.querySelector('#obFree').onclick = () => fin('free', false);
          sh.querySelector('#obNone').onclick = () => fin('none', false);
        });
      }
    };
    draw();
  }

  // ------------------------------------------------------------------ global click handling for data-act
  async function onAct(e) {
    const t = e.target.closest('[data-act]');
    if (!t) return;
    const [act, arg] = t.dataset.act.split(':');
    try {
      if (act === 'inc-profile') return modalProfile();
      if (act === 'inc-paths') return modalPaths();
      if (act === 'inc-path') return modalPath(arg);
      if (act === 'inc-log') return modalLog();
      if (act === 'inc-done') { const m = I().completeStep(); renderMissions(); J.toast(m ? 'آفرین! قدم ثبت شد ✅' : 'مسیر تموم شد 🎉'); return; }
      if (act === 'inc-ask') { const m = I().mission(); showView('chat'); if (m && m.text) send('کمکم کن این ماموریت رو انجام بدم: ' + m.text); return; }
      if (act === 'gen') return modalGen(arg);
      if (act === 'task-add') { const v = $('newTask').value.trim(); if (v) { J.S.tasks.push({ id: J.uid(), text: v, done: false, t: Date.now() }); J.save(); renderMissions(); } return; }
      if (act === 'task-toggle') { const x = J.S.tasks.find((k) => k.id === arg); if (x) { x.done = !x.done; J.save(); renderMissions(); } return; }
      if (act === 'task-del') { J.S.tasks = J.S.tasks.filter((k) => k.id !== arg); J.save(); renderMissions(); return; }
      if (act === 'perm') {
        if (arg === 'notif') { const L = J.native.ln(); if (L) await L.requestPermissions(); } else { await J.perm(arg); }
        return renderAbilities();
      }
      if (act === 'open') { await J.native.call('openSettings', { page: arg }); return; }
      if (act === 'operate') { const g = $('opGoal').value.trim(); if (!g) { J.toast('کار رو بنویس'); return; } showView('chat'); send('اپراتور ' + g); return; }
    } catch (err) { J.logErr('act:' + act, err); J.toast('این کار انجام نشد'); }
  }

  // ------------------------------------------------------------------ boot
  async function boot() {
    window.addEventListener('error', (ev) => J.logErr('window', ev.error || ev.message));
    window.addEventListener('unhandledrejection', (ev) => J.logErr('promise', ev.reason));
    J.S.stats.opens++;
    if (!J.S.stats.firstOpen) J.S.stats.firstOpen = Date.now();
    J.save();
    applyNames();
    buildChips();
    setFace('idle');
    document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => showView(b.dataset.v)));
    ['v-missions', 'v-abilities'].forEach((id) => $(id).addEventListener('click', onAct));
    $('sendBtn').onclick = () => send($('msg').value);
    $('msg').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); send($('msg').value); } });
    $('msg').addEventListener('focus', () => document.body.classList.add('kb'));
    $('msg').addEventListener('blur', () => setTimeout(() => document.body.classList.remove('kb'), 150));
    $('micBtn').onclick = () => { handsFree = !!J.S.settings.handsFree; silentRounds = 0; listenOnce(); };
    $('stopBtn').onclick = () => { J.engine.handle('بس کن', io); };

    J.voice.hooks.onSpeak = (on) => { if (!busy) setFace(on ? 'speaking' : 'idle'); else if (on) setFace('speaking'); };
    try { await J.voice.init(); } catch (e) { J.logErr('voice.init', e); }

    // restore the last part of the conversation
    J.S.history.slice(-14).forEach((m) => addMsg(m.r === 'u' ? 'u' : 'a', m.t, { noSave: true }));

    try {
      const L = J.native.ln();
      if (L && L.addListener) L.addListener('localNotificationActionPerformed', (ev) => {
        const x = ev && ev.notification && ev.notification.extra;
        if (x && x.type === 'talk') setTimeout(() => { handsFree = !!J.S.settings.handsFree; listenOnce(); }, 600);
      });
    } catch (e) { J.logErr('ln.listener', e); }

    if (!J.S.profile.onboarded) onboarding();
    else {
      J.engine.greeting(io);
      if (J.S.settings.persistentNotif) setPersistent(true);
    }
  }

  window.J.ui = { showView, send, addMsg, io, onAct };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
