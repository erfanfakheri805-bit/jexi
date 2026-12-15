/* Jexi - Income Lab: honest, practical paths to earn money + daily missions + earnings log */
(function () {
  'use strict';
  const J = window.J;

  const SKILLS = [
    { id: 'write', t: 'نوشتن و تایپ' },
    { id: 'english', t: 'زبان (انگلیسی یا …)' },
    { id: 'design', t: 'طراحی' },
    { id: 'code', t: 'برنامه‌نویسی' },
    { id: 'video', t: 'ادیت ویدیو' },
    { id: 'sales', t: 'فروش و ارتباط با مردم' },
    { id: 'teach', t: 'درس دادن' },
    { id: 'hands', t: 'کار با دست / فنی' },
    { id: 'voice', t: 'صدا و گویندگی' },
    { id: 'photo', t: 'عکاسی' },
    { id: 'social', t: 'شبکه‌های اجتماعی' },
    { id: 'data', t: 'اکسل و کارهای اداری' },
  ];

  // speed: 3 = fastest first income, 1 = slowest. laptop: needs a computer. cost: 0 = free to start
  const PATHS = [
    { id: 'typing', icon: '⌨️', title: 'تایپ و ویرایش متن', blurb: 'تایپ، بازنویسی و غلط‌گیری برای دانشجوها و کسب‌وکارها.', skills: ['write', 'data'], minHours: 1, laptop: false, cost: 0, speed: 3, first: '۱ تا ۲ هفته',
      steps: ['یه نمونه‌کار کوچیک آماده کن: یه صفحه متن تایپ‌شده یا ویرایش‌شدهٔ بی‌غلط.', 'خدمتت رو تو ۳ خط بنویس: چی انجام می‌دی، چقدر سریعی، تحویل چند ساعته.', 'تو ۲ بازار فریلنس و ۳ گروه یا کانال کاری پروفایل یا پست بذار (با نمونه‌کار).', 'امروز ۵ پیشنهاد کوتاه و اختصاصی بفرست؛ هر کدوم با جزئیات همون پروژه (کپی‌پیست نکن).', 'اولین سفارش رو منصفانه بگیر و زودتر از قولت تحویل بده؛ بعدش بازخورد بخواه.', 'با بازخورد مثبت قیمتت رو ۲۰٪ ببر بالا و یه تعرفهٔ فوری (دو برابر) تعریف کن.'] },
    { id: 'translate', icon: '🌐', title: 'ترجمه', blurb: 'ترجمهٔ متن، زیرنویس و مقاله برای کسب‌وکارها و دانشجوها.', skills: ['english', 'write'], minHours: 1, laptop: false, cost: 0, speed: 3, first: '۱ تا ۳ هفته',
      steps: ['یه متن ۳۰۰ کلمه‌ای رو ترجمه کن و نسخهٔ نهایی رو به‌عنوان نمونه‌کار نگه دار.', 'تخصصت رو انتخاب کن (عمومی، فنی، پزشکی، زیرنویس…) و قیمت هر کلمه یا هر صفحه رو مشخص کن.', 'تو بازارهای فریلنس و گروه‌های دانشجویی خدمتت رو معرفی کن.', 'امروز ۵ پیشنهاد اختصاصی بفرست و یه نمونهٔ کوچیک رایگان (۱۰۰ کلمه) پیشنهاد بده.', 'اولین سفارش رو دقیق و سر وقت تحویل بده و ازش بازخورد بخواه.'] },
    { id: 'design', icon: '🎨', title: 'طراحی لوگو، پست و بنر', blurb: 'هویت بصری ساده برای کسب‌وکارهای کوچک و پیج‌ها.', skills: ['design', 'social'], minHours: 2, laptop: false, cost: 0, speed: 2, first: '۲ تا ۴ هفته',
      steps: ['۳ تا نمونه‌کار برای کسب‌وکارهای فرضی بساز (لوگو، پست اینستاگرام، بنر).', 'یه پکیج ساده با قیمت مشخص تعریف کن (مثلاً ۳ پست یا ۱ لوگو با ۲ بار ویرایش).', '۱۰ کسب‌وکار محلی با پیج ضعیف پیدا کن و برای هر کدوم یه طرح پیشنهادی کوچیک بفرست.', 'اولین پروژه رو با قیمت شروع بگیر و بعد از تحویل ازشون بخواه معرفیت کنن.', 'نمونه‌کارهات رو تو یه پیج یا فایل مرتب جمع کن و تو هر پیشنهاد لینکش رو بذار.'] },
    { id: 'social_manager', icon: '📱', title: 'مدیریت پیج کسب‌وکارهای کوچک', blurb: 'تقویم محتوا، کپشن و پاسخ به پیام‌ها برای فروشگاه‌ها و آرایشگاه‌ها.', skills: ['social', 'write', 'sales'], minHours: 2, laptop: false, cost: 0, speed: 2, first: '۲ تا ۴ هفته',
      steps: ['۵ کسب‌وکار نزدیکت رو انتخاب کن که پیجشون فعاله ولی ضعیفه.', 'برای هر کدوم یه بررسی کوتاه بنویس: ۳ نقطه ضعف + ۳ پیشنهاد فوری.', 'پیام کوتاه و محترمانه بفرست و یه تقویم محتوای یک‌هفته‌ای رایگان هدیه بده.', 'اگه علاقه نشون دادن، یه پکیج ماهانه (تعداد پست + پاسخ‌گویی) با قیمت روشن پیشنهاد بده.', 'نتیجه‌ها (بازدید و پیام‌ها) رو هر هفته گزارش بده تا ماندگار بشن.'] },
    { id: 'code', icon: '💻', title: 'ساخت سایت و ابزار ساده', blurb: 'صفحهٔ معرفی، ربات پیام‌رسان، اسکریپت اکسل و اتوماسیون کوچیک.', skills: ['code'], minHours: 2, laptop: true, cost: 0, speed: 2, first: '۲ تا ۵ هفته',
      steps: ['یه پروژهٔ کوچیک بساز که خودت ازش استفاده می‌کنی و ازش اسکرین‌شات و توضیح بنویس.', 'سه خدمت روشن تعریف کن (مثلاً صفحهٔ معرفی، ربات پاسخ‌گو، اسکریپت گزارش) با قیمت.', 'تو گروه‌های کسب‌وکار و بازارهای فریلنس یه پست با مثال واقعی بذار.', 'برای ۵ نفر که مشکل مشخص دارن پیشنهاد اختصاصی بفرست.', 'اولین پروژه رو کامل مستند تحویل بده و ازش معرفی‌نامه بگیر.'] },
    { id: 'tutor', icon: '🎓', title: 'تدریس خصوصی و آنلاین', blurb: 'درس مدرسه، زبان، موسیقی یا مهارتی که خوب بلدی.', skills: ['teach', 'english'], minHours: 1, laptop: false, cost: 0, speed: 3, first: '۱ تا ۲ هفته',
      steps: ['دقیق انتخاب کن چی تدریس می‌کنی و برای چه سطحی.', 'قیمت هر ساعت و بستهٔ ۴ جلسه‌ای رو مشخص کن.', 'یه جلسهٔ معرفی رایگان ۱۵ دقیقه‌ای تعریف کن.', 'تو گروه‌های محله، مدرسه و شبکه‌ها آگهی بذار و به ۱۰ نفر خودت پیام بده.', 'بعد از اولین جلسه یه گزارش پیشرفت کوتاه برای والدین یا شاگرد بفرست.'] },
    { id: 'video', icon: '🎬', title: 'ادیت ویدیو و ریلز', blurb: 'ادیت ریلز و کلیپ برای پیج‌ها و کسب‌وکارها.', skills: ['video', 'social'], minHours: 2, laptop: false, cost: 0, speed: 2, first: '۲ تا ۴ هفته',
      steps: ['۲ تا ریلز نمونه با موسیقی و زیرنویس بساز.', 'پکیج ماهانه تعریف کن (مثلاً ۸ ریلز در ماه) با قیمت.', 'برای ۱۰ پیج فعال یه نمونهٔ ۱۵ ثانیه‌ای رایگان از ویدیوهای خودشون بساز و بفرست.', 'اولین مشتری رو بگیر و بعد از تحویل ازش بخواه تو پیجش تگت کنه.', 'سرعت و کیفیت تحویل رو ثابت نگه دار؛ همین باعث تکرار سفارش میشه.'] },
    { id: 'digital', icon: '📦', title: 'فروش محصول دیجیتال', blurb: 'قالب، جزوه، فایل اکسل، مجموعه آموزشی کوچیک.', skills: ['write', 'design', 'data', 'teach'], minHours: 2, laptop: true, cost: 0, speed: 1, first: '۴ تا ۸ هفته',
      steps: ['مشکل مشخصی رو انتخاب کن که خودت حلش کردی (مثلاً قالب بودجهٔ ماهانه).', 'یه نسخهٔ کوچیک و کاربردی بساز و روی ۳ نفر تستش کن.', 'قیمتش رو کم ولی منصفانه بذار و صفحهٔ فروش ساده بنویس.', 'با یه پست آموزشی رایگان مرتبط تو شبکه‌ها معرفیش کن.', 'از اولین خریدارها نظر بگیر و نسخهٔ دوم رو بهتر کن.'] },
    { id: 'resell', icon: '🛒', title: 'خرید و فروش هدفمند', blurb: 'خرید از جای ارزون و فروش جای دیگه، فقط در کالاهایی که می‌شناسی.', skills: ['sales'], minHours: 2, laptop: false, cost: 1, speed: 2, first: '۱ تا ۳ هفته',
      steps: ['فقط یه دسته کالا رو انتخاب کن که قیمتش رو خوب می‌شناسی.', 'قیمت‌ها رو یه هفته زیر نظر بگیر و فهرستی از حاشیهٔ سود واقعی بنویس.', 'با یه سرمایهٔ کوچیک که ازدستش ناراحت نمی‌شی یه خرید کوچیک انجام بده.', 'با عکس واقعی و توضیح صادقانه آگهی بذار و سریع جواب بده.', 'سود و هزینه‌ها رو هر بار ثبت کن؛ اگه سود نداشت دستهٔ کالا رو عوض کن.'] },
    { id: 'local', icon: '🛠️', title: 'خدمات محلی و فنی', blurb: 'تعمیرات کوچیک، نظافت، جابه‌جایی، کار با کامپیوتر و موبایل برای همسایه‌ها.', skills: ['hands'], minHours: 1, laptop: false, cost: 0, speed: 3, first: '۱ تا ۲ هفته',
      steps: ['۳ تا کاری که مطمئنی خوب انجام می‌دی رو بنویس.', 'قیمت ساعتی یا هر کار رو مشخص کن و یه کارت ویزیت ساده یا پست بساز.', 'به ۱۰ نفر از آشناها و گروه‌های محله بگو چه خدمتی می‌دی.', 'اولین کار رو تمیز و سروقت انجام بده و عکس قبل و بعد بگیر.', 'از هر مشتری بخواه یه نفر دیگه رو معرفی کنه.'] },
    { id: 'va', icon: '🗂️', title: 'دستیار مجازی', blurb: 'پاسخ به پیام‌ها، وقت‌دهی و ورود داده برای صاحبان کسب‌وکار پرمشغله.', skills: ['write', 'data', 'sales'], minHours: 2, laptop: false, cost: 0, speed: 2, first: '۲ تا ۴ هفته',
      steps: ['فهرست کارهایی که می‌تونی تحویل بدی رو بنویس (پاسخ پیام، وقت‌دهی، جدول، ایمیل).', 'یه پکیج ساعتی (مثلاً ۱۰ ساعت در ماه) با قیمت تعریف کن.', '۱۰ مدیر یا صاحب کسب‌وکار مشغول رو پیدا کن و یه پیشنهاد دو خطی بفرست.', 'اولین هفته رو آزمایشی با گزارش روزانه کار کن.', 'گزارش هفتگی ساده بده تا کارت دیده بشه و ادامه پیدا کنه.'] },
    { id: 'channel', icon: '📣', title: 'پیج یا کانال محتوایی', blurb: 'ساخت مخاطب با محتوای مفید؛ درآمد از همکاری تبلیغاتی و فروش خدمات (بلندمدت).', skills: ['social', 'video', 'write'], minHours: 2, laptop: false, cost: 0, speed: 1, first: '۲ تا ۶ ماه',
      steps: ['یه موضوع مشخص انتخاب کن که هم دوستش داری هم مردم دربارهش سؤال دارن.', '۱۰ ایدهٔ محتوا بنویس و ۳ تاش رو همین هفته منتشر کن.', 'یه برنامهٔ ثابت بذار (مثلاً ۴ پست در هفته) و ۹۰ روز ادامه بده.', 'بعد از ۱ ماه ببین کدوم محتوا بیشتر دیده شد و اون سبک رو تکرار کن.', 'وقتی مخاطب جمع شد، خدمت یا محصول خودت رو معرفی کن، نه فقط تبلیغ دیگران.'] },
    { id: 'voice', icon: '🎙️', title: 'صداگذاری و گویندگی', blurb: 'گویندگی تبلیغ، کتاب صوتی، نریشن ویدیو و پادکست.', skills: ['voice'], minHours: 1, laptop: false, cost: 0, speed: 2, first: '۲ تا ۴ هفته',
      steps: ['یه نمونهٔ ۳۰ ثانیه‌ای تمیز ضبط کن (جای ساکت، گوشی نزدیک دهان).', 'سه حالت صدا نشون بده: رسمی، صمیمی، پرانرژی.', 'برای ۱۰ تولیدکنندهٔ ویدیو یا پادکست پیشنهاد بفرست.', 'اولین پروژه رو کوتاه و با صدای تمیز تحویل بده.', 'نمونه‌های جدید رو به مجموعه‌ات اضافه کن.'] },
    { id: 'photo', icon: '📸', title: 'عکاسی محصول و مناسبت', blurb: 'عکس محصول برای فروشگاه‌های آنلاین، رویدادها و پرتره.', skills: ['photo'], minHours: 2, laptop: false, cost: 0, speed: 2, first: '۲ تا ۴ هفته',
      steps: ['از ۵ محصول مختلف عکس تمیز بگیر (نور پنجره، پس‌زمینهٔ ساده).', 'پکیج بر اساس تعداد عکس تعریف کن (مثلاً ۱۰ عکس با ادیت).', 'به ۱۰ فروشگاه آنلاین کوچیک پیشنهاد بده و یه عکس نمونهٔ رایگان از محصولشون بفرست.', 'اولین سفارش رو سروقت و با فایل مرتب تحویل بده.', 'مجموعهٔ عکس‌ها رو تو یه آلبوم آنلاین جمع کن.'] },
    { id: 'consult', icon: '🧭', title: 'مشاورهٔ تخصصی', blurb: 'مشاورهٔ ساعتی در حوزه‌ای که واقعاً بلدی (کسب‌وکار، تحصیل، فنی، سلامت عمومی نه).', skills: ['teach', 'sales', 'code', 'data'], minHours: 1, laptop: false, cost: 0, speed: 2, first: '۲ تا ۴ هفته',
      steps: ['دقیق بنویس کدوم مشکل خاص رو برای چه کسی حل می‌کنی.', 'یه جلسهٔ ۳۰ دقیقه‌ای با قیمت مشخص و خروجی روشن (مثلاً یه برنامهٔ ۳ مرحله‌ای) تعریف کن.', 'به ۵ نفر از اطرافیان یه جلسهٔ آزمایشی با تخفیف پیشنهاد بده.', 'بعد از جلسه یه خلاصهٔ کتبی بفرست؛ همین باعث دوباره‌خرید میشه.', 'از رضایت مشتری یه جملهٔ کوتاه به‌عنوان نظر بگیر.'] },
  ];

  function profile() { return J.S.income.profile; }
  function pathById(id) { return PATHS.find((p) => p.id === id); }

  function recommend() {
    const pr = profile();
    const have = new Set(pr.skills || []);
    return PATHS.map((p) => {
      let s = 0;
      p.skills.forEach((k) => { if (have.has(k)) s += 3; });
      if (!p.skills.some((k) => have.has(k))) s -= 2;
      s += (pr.hours || 1) >= p.minHours ? 2 : -3;
      if (p.laptop && !pr.laptop) s -= 4;
      if (p.cost === 0) s += 1;
      s += p.speed * 0.5;
      const pct = Math.max(5, Math.min(98, Math.round(40 + s * 6)));
      return { path: p, score: s, pct };
    }).sort((a, b) => b.score - a.score);
  }

  function todayKey() { return J.dayKey(new Date()); }

  function mission() {
    const inc = J.S.income;
    const p = pathById(inc.chosen);
    if (!p) return null;
    const idx = Math.min(inc.progress[p.id] || 0, p.steps.length);
    const done = idx >= p.steps.length;
    return { path: p, idx, total: p.steps.length, text: done ? null : p.steps[idx], done, doneToday: inc.doneToday === todayKey() };
  }

  function choose(id) { J.S.income.chosen = id; J.save(); return pathById(id); }

  function completeStep() {
    const inc = J.S.income;
    const m = mission();
    if (!m || m.done) return null;
    inc.progress[m.path.id] = m.idx + 1;
    const t = todayKey();
    const y = J.dayKey(new Date(Date.now() - 86400000));
    if (inc.streak.last !== t) {
      inc.streak.count = inc.streak.last === y ? inc.streak.count + 1 : 1;
      inc.streak.last = t;
    }
    inc.doneToday = t;
    J.save();
    return mission();
  }

  function logIncome(amount, note) {
    amount = Math.round(+amount);
    if (!amount || amount <= 0) return null;
    J.S.income.log.push({ t: Date.now(), amount, note: note || '' });
    J.save();
    return report();
  }

  function monthKey(ts) {
    try {
      const parts = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { year: 'numeric', month: 'numeric' }).formatToParts(new Date(ts));
      const y = parts.find((p) => p.type === 'year');
      const m = parts.find((p) => p.type === 'month');
      return J.enDigits((y && y.value) + '/' + (m && m.value));
    } catch (e) {
      const d = new Date(ts);
      return d.getFullYear() + '/' + (d.getMonth() + 1);
    }
  }

  function report() {
    const log = J.S.income.log;
    const nowKey = monthKey(Date.now());
    let month = 0, week = 0, total = 0;
    const weekAgo = Date.now() - 7 * 86400000;
    log.forEach((e) => {
      total += e.amount;
      if (monthKey(e.t) === nowKey) month += e.amount;
      if (e.t >= weekAgo) week += e.amount;
    });
    const goal = +profile().goal || 0;
    return { month, week, total, goal, pct: goal ? Math.min(100, Math.round((month / goal) * 100)) : 0, count: log.length, last: log.slice(-5).reverse() };
  }

  // ---- offline text generators ---------------------------------------------------
  function gen(kind, f) {
    const name = f.name || J.S.profile.userName || '';
    const service = f.service || 'خدمتم';
    const price = f.price ? 'قیمت: ' + f.price : 'قیمت بر اساس پروژه و بسیار منصفانه';
    const exp = f.exp ? ' با ' + f.exp + ' تجربه' : '';
    const contact = f.contact || 'پیام خصوصی';
    const pickOne = (a) => a[Math.floor(Math.random() * a.length)];
    if (kind === 'proposal') {
      return pickOne([
        'سلام و وقت بخیر 🌿\n' + (name ? name + ' هستم و ' : '') + service + ' انجام می‌دم' + exp + '.\nقبل از شروع، پروژه‌تون رو با دقت بررسی می‌کنم تا نتیجه‌ای تحویل بدم که راضی باشید. نمونه‌کار رو با کمال میل می‌فرستم.\n' + price + '\nاگه موافق باشید همین امروز شروع می‌کنم و تحویل رو سروقت (یا زودتر) می‌رسونم.\nمنتظر پیام‌تون هستم.',
        'سلام، وقتتون بخیر.\nپروژه‌تون رو دیدم و دقیقاً توی حوزهٔ کاری منه: ' + service + exp + '.\nاگه ۲ تا توضیح بیشتر بدید (هدف، زمان تحویل)، پیشنهاد دقیق و قیمت قطعی رو همین امروز می‌فرستم.\n' + price + '\nممنون از وقتتون.',
      ]);
    }
    if (kind === 'ad') {
      return '📣 ' + service + '\n✅ ' + (f.exp ? 'تجربهٔ ' + f.exp : 'کار تمیز و دقیق') + '\n✅ تحویل سریع و پشتیبانی بعد از کار\n💰 ' + price.replace('قیمت: ', '') + '\n📩 برای هماهنگی: ' + contact;
    }
    if (kind === 'caption') {
      return pickOne([
        service + '؟ کار منه 😎\nاگه دنبال کاری تمیز و سروقت هستید، پیام بدید.\n' + (f.price ? '💰 ' + f.price + '\n' : '') + '#' + service.replace(/\s+/g, '_'),
        'یه کار خوب، همیشه ارزشش رو داره ✨\n' + service + ' با دقت و تعهد.\nبرای سفارش: ' + contact,
      ]);
    }
    return 'سلام وقت بخیر' + (name ? '، ' + name + ' هستم' : '') + '.\nپیام قبلی‌م رو دیدید؟ اگه سؤالی دارید خوشحال می‌شم کمک کنم. اگه الان وقتش مناسب نیست، بفرمایید چه زمانی مناسب‌تره که مزاحم نشم 🌿';
  }

  const WARN = 'هشدار صادقانه: هر کسی که «پول سریع»، «سود تضمینی»، «سرمایه‌گذاری بی‌ریسک» یا «جذب زیرمجموعه» وعده بده، تقریباً همیشه کلاهبرداریه. اینجا فقط مسیرهایی هست که با مهارت و زمان خودت پول درمیاری.';

  J.income = { SKILLS, PATHS, pathById, recommend, mission, choose, completeStep, logIncome, report, gen, WARN, monthKey };
})();
