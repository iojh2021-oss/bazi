/* telecom-ui.js — رابط تب «مخابرات»: گوشی‌ها (قرصی/دکمه‌ای/موبایل)، مرکز، نقشهٔ شبکه، اندازه‌گیری و گزارش تماس.
   منطق و فیزیک در telecom.js است؛ اینجا فقط نمایش و کنترل است. */
(function () {
  'use strict';
  const BZ = window.BZ, h = BZ.h, T = BZ.tel, W = BZ.world, clamp = BZ.clamp;
  const TAU = Math.PI * 2, FONT = BZ.FONT || 'sans-serif';
  const KIND = { loc: 'محلی', mob: 'موبایل', trk: 'بین‌شهری', svc: 'سرویس' };
  const OUT = { hangup: 'قطع توسط مشترک', declined: 'رد شد', noanswer: 'بی‌پاسخ', drop: 'افت سیگنال', power: 'قطع برق', credit: 'اعتبار تمام شد', 'persona-bye': 'پایان مکالمه' };
  const fixedEps = () => T.eps.filter((e) => e.kind === 'fixed');
  const mmss = (s) => BZ.pad2(Math.floor(s / 60)) + ':' + BZ.pad2(Math.floor(s % 60));
  const pct = (v) => (v * 100).toFixed(v < 0.1 && v > 0 ? 1 : 0) + '٪';
  const ring = (e) => e.st === 'ringing';
  const inCall = (e) => (e.kind === 'fixed' ? e.offhook : ['calling', 'talk', 'svc', 'ann', 'busy', 'reorder', 'dialing'].includes(e.st));
  const audioOn = () => BZ.audio.init();

  function meter(label) {
    const v = h('b'), bar = h('i'), row = h('div', { class: 'erow' }, h('span', null, label), h('div', { class: 'ebar' }, bar), v);
    row.set = (txt, frac, color) => { v.textContent = txt; bar.style.width = Math.round(clamp(frac, 0, 1) * 100) + '%'; bar.style.background = color || 'var(--grn)'; };
    return row;
  }
  const section = (title, note, ...kids) => h('section', { class: 'exp' }, h('h3', null, title), note ? h('p', { class: 'note' }, note) : null, ...kids);

  // ================= قرص شماره‌گیر =================
  const ROT = { cx: 130, cy: 130, R: 124, ringR: 84, holeR: 19, stop: 50 };
  const baseAng = (m) => ROT.stop - 30 * m;   // درجه، ساعت‌گرد از شرق؛ سوراخ رقم m (۱۰ = صفر)
  function rotAngle(e) {
    const r = e.rot; if (!r) return 0; const t = performance.now();
    if (t < r.ret0) { const k = clamp((t - r.t0) / r.wind, 0, 1); return r.m * 30 * (k * (2 - k)); }
    return Math.max(0, r.m * 30 - 30 * r.pps * (t - r.ret0) / 1000);
  }
  function drawRotary(g, e) {
    const { cx, cy, R, ringR, holeR } = ROT, ang = rotAngle(e), rad = (d) => d * Math.PI / 180, live = e.offhook && (e.st === 'dialtone' || e.st === 'dialing') && !e.rot;
    g.clearRect(0, 0, 260, 260);
    g.fillStyle = '#16191d'; g.beginPath(); g.arc(cx, cy, R + 4, 0, TAU); g.fill();
    g.fillStyle = '#e9dfc4'; g.font = 'bold 19px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let m = 1; m <= 10; m++) { const a = rad(baseAng(m)); g.fillText(m === 10 ? '0' : String(m), cx + ringR * Math.cos(a), cy + ringR * Math.sin(a)); }
    const gr = g.createRadialGradient(cx - 30, cy - 40, 10, cx, cy, R); gr.addColorStop(0, live ? '#6a7480' : '#454c55'); gr.addColorStop(1, live ? '#2a3038' : '#1f242a');
    g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, R - 6, 0, TAU);
    for (let m = 1; m <= 10; m++) { const a = rad(baseAng(m) + ang), hx = cx + ringR * Math.cos(a), hy = cy + ringR * Math.sin(a); g.moveTo(hx + holeR, hy); g.arc(hx, hy, holeR, 0, TAU, true); }
    g.fill('evenodd');
    g.strokeStyle = '#0008'; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy, R - 6, 0, TAU); g.stroke();
    g.fillStyle = '#d8d2c0'; g.beginPath(); g.arc(cx, cy, 30, 0, TAU); g.fill(); g.fillStyle = '#3a3a38'; g.font = 'bold 11px ' + FONT; g.fillText(e.num, cx, cy);
    const sa = rad(ROT.stop), sx = cx + (R - 2) * Math.cos(sa), sy = cy + (R - 2) * Math.sin(sa);   // گیرهٔ انگشت
    g.save(); g.translate(sx, sy); g.rotate(sa); g.fillStyle = '#c9ccd1'; g.fillRect(-16, -5, 22, 10); g.restore();
    if (!live) { g.fillStyle = 'rgba(0,0,0,.28)'; g.beginPath(); g.arc(cx, cy, R + 4, 0, TAU); g.fill(); }
  }
  function rotaryHit(e, ev, cv) {
    const r = cv.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width * 260 - ROT.cx, y = (ev.clientY - r.top) / r.height * 260 - ROT.cy, d = Math.hypot(x, y), a = Math.atan2(y, x) * 180 / Math.PI;
    if (Math.abs(d - ROT.ringR) > ROT.holeR + 6) return -1;
    for (let m = 1; m <= 10; m++) { let df = ((a - baseAng(m) + 540) % 360) - 180; if (Math.abs(df) < 17) return m === 10 ? 0 : m; }
    return -1;
  }

  // ================= کارت گوشی =================
  function phoneCard(e) {
    const fixed = e.kind === 'fixed', led = BZ.led(fixed ? 'green' : 'amber'), sumSt = h('span', { class: 'tp-st' }), lcd = h('div', { class: 'tp-lcd' }), tr = h('div', { class: 'tp-tr' });
    const inp = h('input', { class: 'inp tp-say', type: 'text', placeholder: 'متنی که می‌خواهید بگویید…', maxlength: 120 });
    const say = (text) => { audioOn(); if (!T.say(e, text)) BZ.toast('فقط هنگام مکالمه (یا آزمون پژواک ۱۰۳) می‌توان صحبت کرد'); inp.value = ''; };
    inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') say(inp.value); });
    const talk = h('div', null, h('div', { class: 'r-ctrl' }, inp, BZ.btn('🗣 بگو', () => say(inp.value), 'go')), h('div', { class: 'presets' }, ['سلام', 'صدای من را می‌شنوید؟', 'خداحافظ'].map((t) => BZ.btn(t, () => say(t), 'sm'))), tr);
    const vol = BZ.slider({ label: 'صدای گوشی', min: 0.2, max: 1.2, step: 0.05, value: e.vol, fmt: (v) => Math.round(v * 100) + '٪', onInput: (v) => { e.vol = v; } });
    const body = h('div', { class: 'tp-body' });
    const vsel = BZ.ntts ? BZ.select(BZ.ntts.voiceOptions(), e.nv || '', (v) => T.setVoice(e, v)) : null, vst = h('span', { class: 'lbl' });
    const vrow = vsel ? h('div', null, h('div', { class: 'r-ctrl' }, h('span', { class: 'lbl' }, '🧠 صدای گوینده'), vsel, BZ.btn('🔊 پیش‌شنود', () => { audioOn(); vst.textContent = 'در حال ساخت صدا…'; T.preview(e, 'سلام، این صدای من روی خط تلفن است.').then(() => { vst.textContent = ''; }); }, 'sm')), vst) : h('span');
    let paintX = () => {};
    if (fixed) {
      const hook = h('button', { class: 'btn big tp-hook', type: 'button', onclick: () => { audioOn(); e.offhook ? T.hang(e) : T.lift(e); } });
      let pad;
      if (e.type === 'rotary') {
        const cv = BZ.cv(260, 260, 'rotary'), g = cv.getContext('2d');
        cv.addEventListener('pointerdown', (ev) => { audioOn(); if (!e.offhook) { BZ.toast('اول گوشی را بردارید'); return; } const d = rotaryHit(e, ev, cv); if (d >= 0) T.dialRotary(e, d); });
        pad = h('div', null, cv, h('p', { class: 'note' }, 'روی سوراخ هر رقم بزنید؛ قرص تا گیره می‌چرخد و با گاورنر ۱۰ پالس بر ثانیه برمی‌گردد و حلقه را قطع/وصل می‌کند (هر رقم = همان تعداد پالس).'));
        paintX = () => drawRotary(g, e);
      } else {
        pad = h('div', { class: 'tp-keys' }, T.KEYS.map((k) => h('button', { class: 'btn tp-key' + (/[0-9]/.test(k) ? '' : ' x'), type: 'button', onclick: () => { audioOn(); T.press(e, k); } }, k)));
      }
      const gsel = BZ.seg(Object.keys(T.GAUGES).map((k) => ({ v: k, t: k + ' mm' })), e.gauge, (v) => { T.setGauge(e, v); }), li = h('div', { class: 'tp-line' });
      body.append(lcd, h('div', { class: 'r-ctrl' }, hook), pad, talk, vol, vrow, h('div', { class: 'r-ctrl' }, h('span', { class: 'lbl' }, 'ضخامت سیم'), gsel), li);
      const oldP = paintX;
      paintX = (now) => {
        oldP(now); hook.textContent = ring(e) ? '☎ جواب دادن (زنگ می‌خورد)' : e.offhook ? '📞 گذاشتن گوشی' : '☎ برداشتن گوشی';
        hook.classList.toggle('go', ring(e) || !e.offhook); hook.classList.toggle('on', e.offhook); gsel.set(e.gauge);
        const I = T.info(e); li.textContent = 'کابل ' + I.km.toFixed(1) + ' km • حلقه ' + Math.round(I.Rl) + ' Ω • جریان ' + I.I.toFixed(1) + ' mA • تضعیف ۱kHz ' + I.att1k.toFixed(1) + ' dB • زنگ ' + Math.round(I.Vring) + ' V' + (I.bell ? '' : ' (بی‌صدا)') + (e.pulseInfo && e.type === 'rotary' ? ' • آخرین رقم: ' + e.pulseInfo.pulses + ' پالس ≈ ' + e.pulseInfo.rate.toFixed(1) + ' pps' : '') + ' — ' + I.msg;
        li.classList.toggle('bad', !I.ok);
      };
    } else {
      const simL = h('div', { class: 'tp-line' }), bars = h('span', { class: 'tp-bars' }, [1, 2, 3, 4, 5].map((i) => h('i', { style: { height: 3 + i * 2 + 'px' } }))), net = h('span', { class: 'lbl' }), ent = h('div', { class: 'tp-ent' });
      const keys = h('div', { class: 'tp-keys m' }, ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', '✱'].map((k) => h('button', { class: 'btn tp-key', type: 'button', onclick: () => { audioOn(); if (k === '⌫') T.mobileClear(e); else if (k !== '✱') T.press(e, k); } }, k)));
      const pw = BZ.toggle('⏻ روشن', e.on, (v) => { audioOn(); T.mobilePower(e, v); }), call = BZ.btn('📞 تماس', () => { audioOn(); T.mobileDial(e); }, 'go'), ans = BZ.btn('✅ جواب', () => { audioOn(); T.answer(e); }, 'go'), end = BZ.btn('⏹ قطع / رد', () => T.hang(e), 'rec');
      body.append(h('div', { class: 'r-ctrl' }, pw, bars, net), lcd, ent, simL, keys, h('div', { class: 'r-ctrl' }, call, ans, end), talk, vol, vrow);
      paintX = () => {
        const I = T.info(e); bars.childNodes.forEach((b, i) => b.classList.toggle('on', e.on && i < I.bars)); pw.set(e.on);
        net.textContent = e.on ? (e.cell ? (W.cells.find((c) => c.id === e.cell) || {}).name + ' • ' + I.dBm + ' dBm' + (e.ho ? ' • هندآور ' + e.ho : '') : 'بدون پوشش') : '';
        const ms = T.mobStatus(e), sm = T.simOf(e); ent.textContent = e.st === 'idle' ? (ms === 'pin' ? '•'.repeat(e.entry.length) || 'PIN' : e.entry || 'شماره را بزنید') : e.dial; ent.classList.toggle('dim', !e.entry && e.st === 'idle');
        call.textContent = ms === 'pin' ? '🔓 تأیید PIN' : '📞 تماس';
        simL.textContent = sm ? 'سیم‌کارت ' + sm.num + ' • IMSI ' + sm.imsi + ' • اعتبار ' + (sm.credit < 0 ? 'نامحدود' : sm.credit.toFixed(1) + ' دقیقه') + (sm.pinOn ? ' • قفل PIN' : '') : 'سیم‌کارت وارد نشده (در تب «🛠 ساخت» یکی بگذارید)';
        ans.style.display = ring(e) ? '' : 'none'; call.disabled = !e.on || e.st !== 'idle' || !e.entry; end.style.display = e.st === 'idle' ? 'none' : '';
      };
    }
    const numEl = h('span', { class: 'tp-num' }, e.num), nameEl = h('b', null, e.name);
    const card = h('details', { class: 'tp-card', open: BZ.store.get('tel.open.' + e.id, e.id === 'e1' || e.id === 'e2') }, h('summary', null, led, nameEl, numEl, sumSt), body);
    card.addEventListener('toggle', () => BZ.store.set('tel.open.' + e.id, card.open));
    let lastTr = '';
    return {
      el: card,
      paint(now) {
        if (vsel && document.activeElement !== vsel && vsel.value !== (e.nv || '')) vsel.value = e.nv || '';
        numEl.textContent = e.num + (fixed && e.port ? ' • پورت ' + e.port : ''); nameEl.textContent = e.name;
        const s = T.statusText(e); sumSt.textContent = s; led.set(ring(e) ? Math.floor(now / 300) % 2 === 0 : inCall(e));
        if (!card.open) return; lcd.textContent = s;
        const t = ((e.call && e.call.tr) || []).slice(-3).map((x) => x.who + ': ' + x.text).join('\n'); if (t !== lastTr) { lastTr = t; tr.textContent = t; }
        paintX(now);
      },
    };
  }

  function phonesPane() {
    const byId = {}, list = h('div'); let sig = '';
    const sync = () => {
      const sg = T.eps.map((e) => e.id).join(); if (sg === sig) return; sig = sg;
      list.replaceChildren(...T.eps.map((e) => { if (!byId[e.id]) byId[e.id] = phoneCard(e); return byId[e.id].el; }));
      Object.keys(byId).forEach((k) => { if (!T.eps.some((e) => e.id === k)) delete byId[k]; });
    };
    sync();
    const plan = h('div', { class: 'tp-plan' }, h('b', null, 'طرح شماره‌گیری: '), 'خطوط ثابت ۴ رقمی با ۲ • موبایل ۴ رقمی با ۹ (شمارهٔ سیم‌کارت) • ۱۰۰ ساعت گویا • ۱۰۱ گزارش اتر • ۱۰۲ رادیو تلفنی • ۱۰۳ آزمون پژواک • ۱۰۴ آزمون خط • ۰۴۱۵۰۱ (علی) و ۰۴۱۵۰۲ (مینا) بین‌شهری. گوشی، موبایل، سیم‌کارت و برج تازه را در تب «🛠 ساخت» بسازید.');
    const el = h('div', { class: 'tp-phones' }, section('گوشی‌ها', 'هر گوشی یک خط واقعی‌نما دارد. از یک گوشی شماره بگیرید و با گوشی دیگر جواب بدهید؛ صدا همان گفتار آفلاین اپ است و از مسیر خط (تضعیف، نویز، تأخیر) می‌گذرد.', plan), list);
    return { el, paint: (now) => { sync(); T.eps.forEach((e) => byId[e.id] && byId[e.id].paint(now)); } };
  }

  // ================= مرکز =================
  function exchangePane() {
    const ex = T.ex, mSoc = meter('باتری'), mLoad = meter('بار مرکز'), mRegs = meter('ثبت‌کنندهٔ ارقام'), mJun = meter('ژانکتور (مسیر تماس)'), mTrunk = meter('دستهٔ بین‌شهری');
    const st = h('div', { class: 'note strong' }), tinfo = h('div', { class: 'tp-line' });
    let cellRows = [], cellSig = ''; const cellHost = h('div', { class: 'etable' });
    const syncCells = () => { const sg = W.cells.map((c) => c.id).join(); if (sg === cellSig) return; cellSig = sg; cellRows = W.cells.map((cl) => ({ cl, m: meter(cl.name), t: h('div', { class: 'tp-line' }) })); cellHost.replaceChildren(...[].concat(...cellRows.map((r) => [r.m, r.t]))); };
    syncCells();
    const mains = BZ.toggle('🔌 برق شهر', ex.mains, (v) => T.setEx('mains', v));
    const med = BZ.seg([{ v: 'cable', t: 'کابل' }, { v: 'microwave', t: 'مایکروویو' }, { v: 'satellite', t: 'ماهواره' }], ex.medium, (v) => T.setEx('medium', v));
    const ec = BZ.toggle('حذف‌کنندهٔ پژواک', ex.ec, (v) => T.setEx('ec', v));
    const progs = Object.keys(W.programs).map((k) => ({ v: k, t: W.programs[k].name || k })), psel = BZ.select(progs, progs.some((p) => p.v === ex.svcProg) ? ex.svcProg : progs[0].v, (v) => T.setEx('svcProg', v));
    const sl = (label, min, max, step, key, fmt) => BZ.slider({ label, min, max, step, value: ex[key], fmt, onInput: (v) => T.setEx(key, v) });
    const peak = BZ.btn('⏰ پرش به ساعت شلوغی (۲۰:۰۰)', () => { W.time = 20 * 3600; BZ.toast('ساعت جهان ۲۰:۰۰'); }), reset = BZ.btn('ریست آمار', () => { Object.values(T.rt.cells).concat([T.rt.trunk]).forEach((g) => { g.off = 0; g.blk = 0; }); });
    const nvSt = h('div', { class: 'tp-line' }), vopts = BZ.ntts ? BZ.ntts.voiceOptions() : [];
    const pv = (who, text) => () => { audioOn(); nvSt.textContent = 'در حال ساخت صدا…'; T.preview(who, text); };
    const vs = (who, cur) => BZ.select(vopts, cur || '', (v) => T.setVoice(who, v));
    const nvSection = BZ.ntts ? section('🧠 صدای عصبی (Piper)', 'گوینده‌ها را از صدای عصبی بارگذاری‌شده انتخاب کنید؛ گفتار به‌جای صدای داخلی ساخته می‌شود و از همان خط تلفن (فیلتر ۳۰۰ تا ۳۴۰۰ هرتز، تضعیف، نویز) رد می‌شود. بار اول بارگذاری مدل حدود ۱۵ ثانیه و ساخت هر جمله چند ثانیه است؛ «پیش‌ساخت» جمله‌های ثابت را از قبل می‌سازد تا تماس‌ها بی‌تأخیر شوند. در حالت‌های بدون مدل یا خطا، خودکار صدای داخلی جایگزین می‌شود.',
      h('div', { class: 'r-ctrl' }, h('span', { class: 'lbl' }, 'اعلان‌ها و سرویس‌های مرکز'), vs('ex', ex.nv), BZ.btn('🔊', pv('ex', 'شمارهٔ گرفته‌شده موجود نیست. لطفاً شماره را بررسی کنید.'), 'sm')),
      h('div', { class: 'r-ctrl' }, h('span', { class: 'lbl' }, 'علی (۰۴۱۵۰۱)'), vs('041501', T.pers['041501'].nv), BZ.btn('🔊', pv('041501', 'بله؟ بفرمایید.'), 'sm')),
      h('div', { class: 'r-ctrl' }, h('span', { class: 'lbl' }, 'مینا (۰۴۱۵۰۲)'), vs('041502', T.pers['041502'].nv), BZ.btn('🔊', pv('041502', 'بله؟ بفرمایید.'), 'sm')),
      h('div', { class: 'r-ctrl' }, h('span', { class: 'lbl' }, 'همهٔ گوشی‌ها'), BZ.select(vopts, '', (v) => T.setVoiceAll(v))),
      h('div', { class: 'r-ctrl' }, BZ.btn('🧠 بارگذاری و پیش‌ساخت جمله‌ها', () => { audioOn(); T.warm(); }, 'go')), nvSt,
      h('p', { class: 'note' }, 'برای هر گوشی جداگانه هم در کارت همان گوشی (تب «گوشی‌ها») صدا انتخاب می‌شود. متن را در کادر «بگو» بنویسید تا با صدای انتخاب‌شده در مکالمه پخش شود.')) : h('span');
    const el = h('div', null,
      section('تغذیه و ظرفیت', 'مرکز با باتری ۴۸ ولت (−۴۸V) کار می‌کند و جریان حلقهٔ همهٔ خط‌ها از آن تأمین می‌شود. با قطع برق شهر فقط باتری می‌ماند و با سرعت زمان جهان تخلیه می‌شود؛ ته باتری کل مرکز خاموش می‌شود.', h('div', { class: 'etable' }, mSoc, mLoad, mRegs, mJun, mTrunk), h('div', { class: 'r-ctrl' }, mains), st, tinfo),
      section('برج‌های موبایل', 'هر برج کانال مکالمهٔ محدود دارد. تماس‌های پس‌زمینهٔ جمعیت (فرایند پواسون با میانگین ۹۰ ثانیه) کانال‌ها را اشغال می‌کنند؛ در ساعت شلوغی (۲۰:۰۰) برج‌ها پر می‌شوند و تماس رد می‌شود. مسدودی نظری از فرمول ارلانگ B.', cellHost, h('div', { class: 'r-ctrl' }, peak, reset)),
      section('تنظیمات مرکز', null,
        h('div', { class: 'r-ctrl' }, h('span', { class: 'lbl' }, 'رسانهٔ بین‌شهری'), med, ec),
        h('p', { class: 'note' }, 'ماهواره: تأخیر ≈ ۲۷۰ms یک‌طرفه؛ بدون حذف‌کنندهٔ پژواک صدای خودتان با تأخیر بیش از نیم‌ثانیه برمی‌گردد.'),
        h('div', { class: 'sl-grid' }, sl('فشار ترافیک شبکه', 0, 3, 0.1, 'load', (v) => '×' + v.toFixed(1)), sl('سرعت قرص (پالس بر ثانیه)', 4, 20, 1, 'pps', (v) => v + ' pps'), sl('مدار بین‌شهری', 1, 6, 1, 'trunkN', (v) => v + ' مدار')),
        h('div', { class: 'r-ctrl' }, h('span', { class: 'lbl' }, 'برنامهٔ خط ۱۰۲ (رادیو تلفنی)'), psel),
        h('p', { class: 'note' }, 'سرعت قرص را به زیر ۵ یا بالای ۱۵ ببرید و با گوشی قرصی شماره بگیرید: پالس‌گیر مرکز قطع‌های خارج از ۲۰ تا ۱۳۰ میلی‌ثانیه را نمی‌پذیرد و رقم گم می‌شود.')), nvSection);
    return {
      el,
      paint() {
        syncCells();
        if (BZ.ntts) { const N = T.nv; nvSt.textContent = (N.warm ? 'پیش‌ساخت ' + N.warm.i + ' از ' + N.warm.n + ' • ' : '') + (N.busy ? 'در حال ساخت صدا (' + N.busy + ') • ' : '') + 'موتور: ' + BZ.ntts.diagState() + (N.err ? ' • خطا: ' + N.err : ''); }
        mSoc.set(pct(ex.soc) + (ex.mains ? ' (شارژ)' : ' (تخلیه)'), ex.soc, ex.soc < 0.25 ? 'var(--red)' : 'var(--grn)'); mLoad.set(ex.loadA.toFixed(2) + ' A', ex.loadA / 6, 'var(--amb)');
        mRegs.set(T.regs.used + ' / ' + ex.regs, T.regs.used / ex.regs); mJun.set(T.calls.length + ' / ' + ex.jun, T.calls.length / ex.jun);
        const tr = T.rt.trunk; mTrunk.set(tr.bg + '+' + tr.use + ' / ' + tr.N, (tr.bg + tr.use) / tr.N, tr.bg + tr.use >= tr.N ? 'var(--red)' : 'var(--amb)');
        st.textContent = ex.alive ? (ex.mains ? 'مرکز عادی کار می‌کند.' : 'برق شهر قطع است؛ مرکز روی باتری کار می‌کند.') : 'مرکز خاموش است: بوق آزاد و زنگ وجود ندارد. برق شهر را وصل کنید و منتظر شارژ ۲۰٪ بمانید.';
        tinfo.textContent = 'مدار بین‌شهری: بار ' + (tr.A || 0).toFixed(1) + ' ارلانگ • مسدودی نظری ' + pct(T.erlangB(tr.A || 0, tr.N)) + ' • مشاهده‌شده ' + (tr.off ? pct(tr.blk / tr.off) : '—') + ' از ' + tr.off + ' تلاش';
        cellRows.forEach((r) => {
          const g = T.rt.cells[r.cl.id]; if (!g) return; r.m.firstChild.textContent = r.cl.name; r.m.set((r.cl.off ? 'خاموش • ' : '') + (g.bg + g.use) + ' / ' + g.N, (g.bg + g.use) / g.N, g.bg + g.use >= g.N ? 'var(--red)' : '#4fd1ff');
          r.t.textContent = 'پس‌زمینه ' + g.bg + ' + شما ' + g.use + ' • بار ' + (g.A || 0).toFixed(1) + ' ارلانگ • مسدودی نظری ' + pct(T.erlangB(g.A || 0, g.N)) + ' • مشاهده‌شده ' + (g.off ? pct(g.blk / g.off) : '—') + ' از ' + g.off;
        });
      },
    };
  }

  // ================= نقشهٔ شبکه =================
  const VX0 = 30, VY0 = 35, VS = 14;   // پنجرهٔ ۴۰×۴۰ کیلومتر روی مرکز، ۱۴ پیکسل بر کیلومتر
  const px = (x) => (x - VX0) * VS, py = (y) => (y - VY0) * VS;
  function coverageR(cl) { let r = 0; const env = W.env, n = W.isNight(); for (let d = 0.5; d < 40; d += 0.25) { if (BZ.rf.strength(cl, Object.assign({}, env, { rx: { x: cl.x + d, y: cl.y } }), n) >= 0.25) r = d; else if (d > r + 3) break; } return r; }
  function mapPane() {
    const cv = BZ.cv(560, 560, 'map'), g = cv.getContext('2d'); let drag = null;
    const toW = (ev) => { const r = cv.getBoundingClientRect(); return [VX0 + (ev.clientX - r.left) / r.width * 40, VY0 + (ev.clientY - r.top) / r.height * 40]; };
    cv.addEventListener('pointerdown', (ev) => { const [x, y] = toW(ev); let best = null, bd = 22 / VS; T.eps.forEach((e) => { const d = Math.hypot(e.x - x, e.y - y); if (d < bd) { bd = d; best = e; } }); W.cells.forEach((cl) => { const d = Math.hypot(cl.x - x, cl.y - y); if (d < bd) { bd = d; best = cl; } }); if (best) { drag = best; cv.setPointerCapture(ev.pointerId); } });
    cv.addEventListener('pointermove', (ev) => { if (!drag) return; const [x, y] = toW(ev), cx = clamp(x, VX0 + 1, VX0 + 39), cy = clamp(y, VY0 + 1, VY0 + 39); if (drag.band === 'CELL') T.moveCell(drag, cx, cy); else { T.move(drag, cx, cy); if (drag.kind === 'mobile') T.reselect(drag); } });
    const end = () => { if (drag) { drag = null; T.save(); } }; cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
    const exX = () => px(T.ex.x), exY = () => py(T.ex.y);
    const line = (x1, y1, x2, y2) => { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); };
    function paint(now) {
      g.fillStyle = '#080d11'; g.fillRect(0, 0, 560, 560); g.strokeStyle = '#16212b'; g.lineWidth = 1;
      for (let k = 0; k <= 40; k += 5) { line(k * VS, 0, k * VS, 560); line(0, k * VS, 560, k * VS); }
      g.fillStyle = '#51606c'; g.font = '11px ' + FONT; g.textAlign = 'left'; for (let k = 0; k < 40; k += 10) { g.fillText((VX0 + k) + ' km', k * VS + 3, 556); g.fillText((VY0 + k) + '', 3, k * VS + 12); }
      W.cells.forEach((cl) => { const r = T.coverageR(cl); g.fillStyle = 'rgba(79,209,255,.06)'; g.strokeStyle = 'rgba(79,209,255,.35)'; g.lineWidth = 1; g.beginPath(); g.arc(px(cl.x), py(cl.y), r * VS, 0, TAU); g.fill(); g.stroke(); });
      g.lineWidth = 1.5; g.setLineDash([5, 5]); g.strokeStyle = '#59636d'; W.cells.forEach((cl) => line(px(cl.x), py(cl.y), exX(), exY())); g.setLineDash([]);
      fixedEps().forEach((e) => { const I = T.info(e); g.strokeStyle = !I.ok ? '#e5564a' : I.weak ? '#e8b130' : '#37c27a'; g.lineWidth = { '0.4': 1.5, '0.5': 2.2, '0.6': 3, '0.9': 4.5 }[e.gauge]; line(px(e.x), py(e.y), exX(), exY()); g.fillStyle = '#9aa7b2'; g.font = '11px ' + FONT; g.textAlign = 'center'; g.fillText(e.km.toFixed(1) + ' km', (px(e.x) + exX()) / 2, (py(e.y) + exY()) / 2 - 5); });
      T.eps.filter((e) => e.kind === 'mobile' && e.cell).forEach((e) => { const cl = W.cells.find((c) => c.id === e.cell); g.strokeStyle = 'rgba(79,209,255,' + (0.25 + 0.6 * e.q) + ')'; g.lineWidth = 1.5; g.setLineDash([2, 4]); line(px(e.x), py(e.y), px(cl.x), py(cl.y)); g.setLineDash([]); });
      T.calls.forEach((c) => {   // مسیر تماس‌های فعال: خط‌چین متحرک
        g.lineWidth = 4; g.strokeStyle = c.phase === 'ring' ? '#ff9d3b' : '#ffe28a'; g.setLineDash([8, 8]); g.lineDashOffset = -((now / 30) % 16);
        [c.a, c.b].filter(Boolean).forEach((e) => { if (e.kind === 'fixed') line(px(e.x), py(e.y), exX(), exY()); else if (e.cell) { const cl = W.cells.find((x) => x.id === e.cell); line(px(e.x), py(e.y), px(cl.x), py(cl.y)); line(px(cl.x), py(cl.y), exX(), exY()); } });
        if (c.kind === 'trk') line(exX(), exY(), 548, 12);
        g.setLineDash([]); g.lineDashOffset = 0;
      });
      g.fillStyle = '#9aa7b2'; g.font = '12px ' + FONT; g.textAlign = 'right'; g.fillText('شهر مجاور (۰۴۱) ↗', 552, 30);
      W.cells.forEach((cl) => { const x = px(cl.x), y = py(cl.y); const col = cl.off ? '#5b6670' : '#4fd1ff'; g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y - 12); g.lineTo(x - 7, y + 8); g.lineTo(x + 7, y + 8); g.closePath(); g.stroke(); g.beginPath(); g.arc(x, y - 12, 3, 0, TAU); g.fill(); const u = T.rt.cells[cl.id] || { bg: 0, use: 0, N: cl.tch }; g.font = '11px ' + FONT; g.textAlign = 'center'; g.fillText(cl.name + ' ' + (u.bg + u.use) + '/' + u.N, x, y + 22); });
      const ex = T.ex; g.fillStyle = ex.alive ? '#e8b130' : '#6b4a3a'; g.fillRect(exX() - 11, exY() - 11, 22, 22); g.fillStyle = '#1b1405'; g.font = 'bold 12px ' + FONT; g.textAlign = 'center'; g.fillText('☎', exX(), exY() + 4); g.fillStyle = '#e8b130'; g.fillText(ex.name, exX(), exY() + 26);
      T.eps.forEach((e) => {
        const x = px(e.x), y = py(e.y), on = e.kind === 'fixed' ? e.offhook : e.st !== 'idle';
        if (e.kind === 'fixed') { g.fillStyle = on ? '#ffe28a' : '#d9dee3'; g.beginPath(); g.moveTo(x - 10, y + 8); g.lineTo(x - 10, y - 2); g.lineTo(x, y - 11); g.lineTo(x + 10, y - 2); g.lineTo(x + 10, y + 8); g.closePath(); g.fill(); }
        else { g.fillStyle = !e.on ? '#555' : on ? '#ffe28a' : '#9be3ff'; g.fillRect(x - 5, y - 9, 10, 18); g.fillStyle = '#0a1217'; g.fillRect(x - 3, y - 6, 6, 9); }
        g.fillStyle = ring(e) && Math.floor(now / 300) % 2 ? '#ff9d3b' : '#e6edf2'; g.font = '11px ' + FONT; g.textAlign = 'center'; g.fillText(e.num, x, y + 24);
        if (e.kind === 'mobile' && e.on) { g.fillStyle = '#9aa7b2'; g.fillText(e.cell ? Math.round(e.q * 100) + '٪' : 'بدون پوشش', x, y - 14); }
      });
    }
    const el = section('نقشهٔ شبکه', 'نقشه روی مرکز (۴۰×۴۰ کیلومتر از نقشهٔ ۱۰۰×۱۰۰ اتر) بزرگ شده است. خانه‌ها و موبایل‌ها را بکشید: طول کابل، جریان حلقه، تضعیف، پوشش، ثبت‌نام و هندآور همان لحظه عوض می‌شود. رنگ کابل: سبز سالم، زرد ضعیف (<۱۸mA)، قرمز بی‌جریان (<۱۰mA). دایره‌ها برد برج‌اند (قدرت ≥ ۲۵٪) و با نویز و تداخل اتر کوچک و بزرگ می‌شوند.', cv,
      h('p', { class: 'note' }, 'برج‌ها همان باند «موبایل» در تب آزمایشگاه ← محیط اتر هستند.'));
    return { el, paint };
  }

  // ================= اندازه‌گیری =================
  function measurePane() {
    let sel = fixedEps()[0].id;
    const sc = BZ.cv(560, 190, 'scope'), g1 = sc.getContext('2d'), fr = BZ.cv(560, 190, 'scope'), g2 = fr.getContext('2d'), dt = BZ.cv(560, 190, 'scope'), g3 = dt.getContext('2d'), er = BZ.cv(560, 200, 'scope'), g4 = er.getContext('2d');
    const seg = h('div'); let segSig = '';
    const syncSeg = () => { const f = fixedEps(), sg = f.map((e) => e.id + e.num).join(); if (sg === segSig) return; segSig = sg; if (!f.some((e) => e.id === sel)) sel = f[0].id; seg.replaceChildren(BZ.seg(f.map((e) => ({ v: e.id, t: e.num })), sel, (v) => { sel = v; })); };
    syncSeg();
    const info = h('div', { class: 'tp-line' }), dinfo = h('div', { class: 'tp-line' });
    const E = () => T.eps.find((e) => e.id === sel);
    const frame = (g, w, hh, title) => { g.fillStyle = '#080d11'; g.fillRect(0, 0, w, hh); g.strokeStyle = '#16212b'; g.lineWidth = 1; for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(0, hh * i / 4); g.lineTo(w, hh * i / 4); g.stroke(); } g.fillStyle = '#e8b130'; g.font = 'bold 12px ' + FONT; g.textAlign = 'right'; g.fillText(title, w - 8, 16); };
    function loopScope(e) {
      const L = T.lineOf(e), tNow = performance.now(), span = 4000, t0 = tNow - span, Imax = Math.max(35, L.I * 1.25), X = (t) => (t - t0) / span * 560, Y = (i) => 170 - (i / Imax) * 140;
      frame(g1, 560, 190, 'جریان حلقه ' + e.num + ' (۴ ثانیه اخیر)');
      g1.strokeStyle = '#7a2a22'; g1.setLineDash([4, 4]); g1.beginPath(); g1.moveTo(0, Y(T.I_MIN)); g1.lineTo(560, Y(T.I_MIN)); g1.stroke(); g1.setLineDash([]); g1.fillStyle = '#c0574c'; g1.font = '10px ' + FONT; g1.textAlign = 'left'; g1.fillText('آستانهٔ تشخیص ۱۰ mA', 6, Y(T.I_MIN) - 3);
      let closed = false; const ev = e.loop.filter((x) => x.t <= t0); if (ev.length) closed = !ev[ev.length - 1].open;
      g1.strokeStyle = '#37c27a'; g1.lineWidth = 2; g1.beginPath(); let y = Y(closed ? L.I : 0); g1.moveTo(0, y);
      e.loop.filter((x) => x.t > t0).forEach((x) => { const xx = X(x.t); g1.lineTo(xx, y); y = Y(x.open ? 0 : L.I); g1.lineTo(xx, y); }); g1.lineTo(560, y); g1.stroke();
      g1.fillStyle = '#9aa7b2'; g1.textAlign = 'left'; g1.fillText(L.I.toFixed(1) + ' mA وقتی گوشی برداشته است', 6, 14);
    }
    function response(e) {
      const L = T.lineOf(e), f0 = 200, f1 = 4000, X = (f) => 30 + (Math.log(f / f0) / Math.log(f1 / f0)) * 520, top = Math.max(20, T.attAt(e, 3400) * 1.2), Y = (db) => 20 + (db / top) * 150;
      frame(g2, 560, 190, 'تضعیف خط ' + e.num + ' بر حسب فرکانس'); g2.fillStyle = 'rgba(79,209,255,.08)'; g2.fillRect(X(300), 20, X(3400) - X(300), 150);
      g2.strokeStyle = '#e8b130'; g2.lineWidth = 2; g2.beginPath(); for (let i = 0; i <= 80; i++) { const f = f0 * Math.pow(f1 / f0, i / 80), x = X(f), y = Y(T.attAt(e, f)); i ? g2.lineTo(x, y) : g2.moveTo(x, y); } g2.stroke();
      g2.fillStyle = '#9aa7b2'; g2.font = '10px ' + FONT; g2.textAlign = 'center'; [300, 1000, 3400].forEach((f) => { g2.fillText(f >= 1000 ? f / 1000 + 'k' : f, X(f), 184); });
      g2.textAlign = 'left'; g2.fillText('۰ dB', 4, 26); g2.fillText(top.toFixed(0) + ' dB', 4, 170); g2.fillStyle = '#e8b130'; g2.fillText(L.att1k.toFixed(1) + ' dB در ۱kHz • ' + T.attAt(e, 3000).toFixed(1) + ' dB در ۳kHz', X(300) + 6, Y(L.att1k) - 6);
      info.textContent = 'α = √(ωR′C/2): R′ = ' + (2 * T.GAUGES[e.gauge]).toFixed(0) + ' Ω/km (حلقه)، C = ۵۰ nF/km. فرکانس بالا بیشتر تضعیف می‌شود، پس خط بلند صدا را «خفه» می‌کند. ناحیهٔ آبی باند تلفن ۳۰۰ تا ۳۴۰۰ هرتز است. مقاومت حلقه ' + Math.round(L.Rl) + ' Ω ⇒ جریان ' + L.I.toFixed(1) + ' mA، ولتاژ زنگ در گوشی ' + L.Vring.toFixed(0) + ' V.';
    }
    function dtmf() {
      const d = T.dtmf; frame(g3, 560, 190, 'دیکودر DTMF (Goertzel، پنجرهٔ ۴۰ms در ۸kHz)');
      const names = T.DTMF_L.concat(T.DTMF_H);
      if (!d) { g3.fillStyle = '#9aa7b2'; g3.font = '13px ' + FONT; g3.textAlign = 'center'; g3.fillText('با گوشی دکمه‌ای شماره بگیرید تا طیف دو آهنگ اینجا دیده شود', 280, 100); dinfo.textContent = ''; return; }
      const mx = Math.max(0.3, Math.max.apply(null, d.mags)); d.mags.forEach((m, i) => { const x = 22 + i * 66, hh = (m / mx) * 120; g3.fillStyle = i < 4 ? '#4fd1ff' : '#e8b130'; g3.fillRect(x, 150 - hh, 44, hh); g3.fillStyle = '#c8d6e0'; g3.font = '11px ' + FONT; g3.textAlign = 'center'; g3.fillText(names[i] + '', x + 22, 168); g3.fillText(m.toFixed(2), x + 22, 144 - hh); });
      dinfo.textContent = 'کلید ' + d.sent + ' ← ' + (d.ok ? 'خوانده شد: ' + d.digit : 'رد شد: ' + d.reason) + ' • twist = ' + d.twist.toFixed(1) + ' dB (حد مجاز ‎−۸ تا ‎+۴). فرکانس بالا روی خط بلند بیشتر ضعیف می‌شود و نویز/تداخل اتر آهنگ‌ها را به هم می‌ریزد.';
    }
    function erlang() {
      frame(g4, 560, 200, 'مسدودی ارلانگ B بر حسب بار'); const A0 = 8, X = (a) => 30 + (a / A0) * 520, Y = (b) => 175 - b * 150 / 0.6;
      [[3, '#e8b130'], [6, '#4fd1ff']].forEach(([N, col]) => { g4.strokeStyle = col; g4.lineWidth = 2; g4.beginPath(); for (let i = 0; i <= 80; i++) { const a = A0 * i / 80, b = Math.min(0.6, T.erlangB(a, N)); i ? g4.lineTo(X(a), Y(b)) : g4.moveTo(X(a), Y(b)); } g4.stroke(); g4.fillStyle = col; g4.font = '11px ' + FONT; g4.textAlign = 'left'; g4.fillText('N = ' + N, X(A0) - 46, N === 3 ? Y(0.55) : Y(0.1)); });
      const dot = (A, N, col, lab) => { const b = Math.min(0.6, T.erlangB(A, N)); g4.fillStyle = col; g4.beginPath(); g4.arc(X(Math.min(A0, A)), Y(b), 4, 0, TAU); g4.fill(); g4.textAlign = 'center'; g4.fillText(lab, X(Math.min(A0, A)), Y(b) - 8); };
      T.rt.trunk.A != null && dot(T.rt.trunk.A, T.rt.trunk.N, '#ff9d3b', 'بین‌شهری'); W.cells.forEach((cl) => { const g = T.rt.cells[cl.id]; if (g.A != null) dot(g.A, g.N, '#8ff0b8', cl.name.slice(-1)); });
      g4.fillStyle = '#9aa7b2'; g4.textAlign = 'center'; g4.fillText('بار پیشنهادی (ارلانگ) ←', 280, 195); g4.textAlign = 'left'; g4.fillText('۶۰٪', 4, 26); g4.fillText('۰', 4, 175);
    }
    const el = h('div', null,
      section('جریان حلقه و پالس‌ها', 'خط را انتخاب کنید و با گوشی قرصی شماره بگیرید: هر رقم همان تعداد قطع کوتاه جریان است (۶۰٪ قطع، ۴۰٪ وصل).', h('div', { class: 'r-ctrl' }, h('span', { class: 'lbl' }, 'خط'), seg), sc),
      section('پاسخ فرکانسی خط', null, fr, info),
      section('دیکودر DTMF', null, dt, dinfo),
      section('ترافیک و ارلانگ', 'منحنی‌ها مسدودی نظری برای ۳ مدار (بین‌شهری) و ۶ کانال (برج) هستند؛ نقطه‌ها وضعیت فعلی. با ساعت جهان و «فشار ترافیک» در تب مرکز جابه‌جا می‌شوند.', er));
    return { el, paint() { syncSeg(); const e = E(); loopScope(e); response(e); dtmf(); erlang(); } };
  }


  // ================= ساخت و تنظیم =================
  function builderPane() {
    const host = h('div'); let sig = '', live = [];
    const fxF = { type: 'dtmf', gauge: '0.5', dist: 3, ang: 90 }, mbF = { sim: 'new', dist: 2, ang: 200 }, smF = { credit: 30 }, ceF = { power: 0.5, tch: 6, dist: 8, ang: 300 };
    const sigNow = () => T.eps.map((e) => e.id + ':' + e.simId).join() + '|' + T.sims.map((x) => x.id).join() + '|' + W.cells.map((c) => c.id).join();
    const field = (label, ...k) => h('div', { class: 'r-ctrl' }, h('span', { class: 'lbl' }, label), ...k);
    const inp = (v, ph, type) => { const i = h('input', { class: 'inp', type: type || 'text', placeholder: ph || '' }); i.value = v == null ? '' : v; i.style.flex = '1 1 110px'; return i; };
    const sl = (label, min, max, step, value, fmt, fn) => BZ.slider({ label, min, max, step, value, fmt, onInput: fn });
    const fail = (r) => { if (r) { BZ.toast(typeof r === 'string' ? r : r.err || ''); return true; } return false; };
    const gaugeSeg = (v, fn) => BZ.seg(Object.keys(T.GAUGES).map((k) => ({ v: k, t: k + ' mm' })), v, fn);
    const ang = (o) => sl('جهت از مرکز', 0, 360, 15, o.ang, (v) => v + '°', (v) => { o.ang = v; });
    const dist = (o) => sl('فاصله از مرکز', 0.3, 18, 0.1, o.dist, (v) => v.toFixed(1) + ' km', (v) => { o.dist = v; });

    function fixedRow(e) {
      const num = inp(e.num, '۲۲xx'), gs = gaugeSeg(e.gauge, (v) => T.setCable(e, { gauge: v })), info = h('div', { class: 'tp-line' });
      const fs = BZ.seg([{ v: 'ok', t: 'سالم' }, { v: 'wet', t: 'رطوبت' }, { v: 'cut', t: 'قطع' }], e.fault || 'ok', (v) => T.setCable(e, { fault: v }));
      live.push(() => { const I = T.info(e); info.textContent = 'پورت ' + e.port + ' • کابل ' + I.km.toFixed(1) + ' km • حلقه ' + Math.round(I.Rl) + ' Ω • ' + I.I.toFixed(1) + ' mA • ' + I.msg; info.classList.toggle('bad', !I.ok); });
      return h('details', { class: 'tp-card' }, h('summary', null, h('b', null, e.name), h('span', { class: 'tp-num' }, e.num), h('span', { class: 'tp-st' }, (e.type === 'rotary' ? 'قرصی' : 'دکمه‌ای') + (e.custom ? ' • افزوده' : ''))),
        field('شمارهٔ خط', num, BZ.btn('تغییر شماره', () => { if (!fail(T.setNumber(e, num.value))) { BZ.toast('شمارهٔ خط ' + e.num + ' شد'); rebuild(); } }, 'sm')),
        field('ضخامت سیم', gs), sl('کابل اضافه (سیم داخلی/پیچ‌وخم)', 0, 15, 0.5, e.extra || 0, (v) => v.toFixed(1) + ' km', (v) => T.setCable(e, { extra: v })), field('وضعیت کابل', fs), info,
        e.custom ? BZ.btn('🗑 حذف این گوشی', () => { if (!fail(T.removeEp(e))) rebuild(); }, 'rec') : h('span'));
    }
    function secFixed() {
      const nm = inp('', 'نام (مثلاً مغازه)'), nu = inp('', 'خودکار: ' + T.freeNum('fixed'));
      return section('خط‌های ثابت و کابل‌کشی (MDF)', 'هر گوشی ثابت یک جفت‌سیم مسی تا یک «پورت» روی توزیع‌کنندهٔ اصلی (MDF) مرکز دارد. ضخامت سیم، طول کابل اضافه و خرابی (قطع، رطوبت) را بسازید و روی تب «اندازه‌گیری» اثرش را ببینید. گوشی تازه را روی «نقشه» بکشید تا کابلش کوتاه/بلند شود.',
        sl('ظرفیت پورت‌های مرکز', 4, 32, 1, T.ex.ports, (v) => v + ' پورت', (v) => T.setEx('ports', v)),
        h('div', { class: 'etable' }, T.eps.filter((e) => e.kind === 'fixed').map(fixedRow)),
        h('h4', null, 'نصب گوشی ثابت تازه'), field('نام', nm), field('شماره', nu), field('نوع', BZ.seg([{ v: 'dtmf', t: 'دکمه‌ای' }, { v: 'rotary', t: 'قرصی' }], fxF.type, (v) => { fxF.type = v; })), field('ضخامت سیم', gaugeSeg(fxF.gauge, (v) => { fxF.gauge = v; })), dist(fxF), ang(fxF),
        BZ.btn('➕ نصب گوشی ثابت', () => { const r = T.addFixed({ name: nm.value, num: nu.value, type: fxF.type, gauge: fxF.gauge, dist: fxF.dist, ang: fxF.ang }); if (!fail(r)) { BZ.toast('نصب شد: ' + r.e.num + ' — روی نقشه می‌توانید جابه‌جایش کنید'); rebuild(); } }, 'go'));
    }
    function mobileRow(e) {
      const opts = [{ v: '', t: 'بدون سیم‌کارت' }].concat(T.sims.map((x) => ({ v: x.id, t: x.num + (T.eps.some((o) => o !== e && o.simId === x.id) ? ' (در گوشی دیگر)' : '') })));
      const sel = BZ.select(opts, e.simId || '', (v) => { if (!fail(T.insertSim(e, v || null))) rebuild(); }), info = h('div', { class: 'tp-line' });
      live.push(() => { const I = T.info(e), ms = T.mobStatus(e); info.textContent = (e.on ? 'روشن' : 'خاموش') + ' • ' + (ms === 'ok' ? (e.cell ? ((W.cells.find((c) => c.id === e.cell) || {}).name + ' • ' + I.dBm + ' dBm') : 'بدون پوشش') : T.MOBMSG[ms]); });
      return h('details', { class: 'tp-card' }, h('summary', null, h('b', null, e.name), h('span', { class: 'tp-num' }, e.num), h('span', { class: 'tp-st' }, e.custom ? 'افزوده' : '')), field('سیم‌کارت داخل گوشی', sel), info,
        e.custom ? BZ.btn('🗑 حذف این موبایل', () => { if (!fail(T.removeEp(e))) rebuild(); }, 'rec') : h('span'));
    }
    function secMobile() {
      const nm = inp('', 'نام موبایل'), free = [{ v: 'new', t: 'سیم‌کارت تازه صادر شود' }, { v: '', t: 'بدون سیم‌کارت' }].concat(T.sims.filter((x) => !T.eps.some((e) => e.simId === x.id)).map((x) => ({ v: x.id, t: x.num })));
      if (!free.some((o) => o.v === mbF.sim)) mbF.sim = 'new';
      return section('موبایل‌ها', 'شمارهٔ موبایل همان شمارهٔ سیم‌کارت داخل آن است؛ سیم‌کارت را جابه‌جا کنید تا شماره با آن جابه‌جا شود. بدون سیم‌کارت، غیرفعال یا قفل‌بودن ⇒ بدون شبکه.',
        h('div', { class: 'etable' }, T.eps.filter((e) => e.kind === 'mobile').map(mobileRow)),
        h('h4', null, 'افزودن موبایل تازه'), field('نام', nm), field('سیم‌کارت', BZ.select(free, mbF.sim, (v) => { mbF.sim = v; })), dist(mbF), ang(mbF),
        BZ.btn('➕ افزودن موبایل', () => { const r = T.addMobile({ name: nm.value, simId: mbF.sim, dist: mbF.dist, ang: mbF.ang }); if (!fail(r)) { BZ.toast('موبایل تازه روشن است'); rebuild(); } }, 'go'));
    }
    function simCard(sm) {
      const num = inp(sm.num, '۹xxx'), pin = inp(sm.pin, 'PIN ۴ تا ۸ رقم', 'password'), puk = inp('', 'PUK'), info = h('div', { class: 'tp-line' });
      live.push(() => { const e = T.eps.find((x) => x.simId === sm.id); info.textContent = 'IMSI ' + sm.imsi + ' • PUK ' + sm.puk + ' • اعتبار ' + (sm.credit < 0 ? 'نامحدود' : sm.credit.toFixed(1) + ' دقیقه') + ' • ' + (e ? 'داخل «' + e.name + '»' : 'بیرون از گوشی') + (sm.tries ? ' • PIN اشتباه ' + sm.tries + '/۳' : ''); });
      return h('details', { class: 'tp-card' }, h('summary', null, h('b', null, 'سیم‌کارت'), h('span', { class: 'tp-num' }, sm.num), h('span', { class: 'tp-st' }, (sm.active ? '' : 'غیرفعال • ') + (sm.custom ? 'افزوده' : ''))),
        field('شماره', num, BZ.btn('تغییر شماره', () => { if (!fail(T.setSim(sm.id, { num: num.value }))) { BZ.toast('شماره شد ' + sm.num); rebuild(); } }, 'sm')),
        BZ.toggle('اعتبار نامحدود', sm.credit < 0, (v) => { T.setSim(sm.id, { credit: v ? -1 : 30 }); rebuild(); }),
        sm.credit < 0 ? h('span') : h('div', null, sl('اعتبار', 0, 120, 1, Math.min(120, Math.round(sm.credit)), (v) => v + ' دقیقه', (v) => T.setSim(sm.id, { credit: v })), BZ.btn('+۱۰ دقیقه شارژ', () => { T.setSim(sm.id, { credit: sm.credit + 10 }); rebuild(); }, 'sm')),
        field('رمز PIN', pin, BZ.btn('ذخیره PIN', () => { if (!fail(T.setSim(sm.id, { pin: pin.value }))) BZ.toast('PIN ذخیره شد'); }, 'sm')),
        BZ.toggle('قفل PIN فعال (هنگام روشن‌شدن PIN بخواهد)', sm.pinOn, (v) => { if (fail(T.setSim(sm.id, { pinOn: v }))) rebuild(); }),
        BZ.toggle('سیم‌کارت فعال', sm.active, (v) => { T.setSim(sm.id, { active: v }); rebuild(); }),
        field('باز کردن قفل', puk, BZ.btn('باز کن با PUK', () => { if (!fail(T.unblock(sm.id, puk.value))) BZ.toast('قفل باز شد'); }, 'sm')), info,
        sm.custom ? BZ.btn('🗑 حذف سیم‌کارت', () => { if (!fail(T.removeSim(sm.id))) rebuild(); }, 'rec') : h('span'));
    }
    function secSims() {
      const nu = inp('', 'خودکار: ' + T.freeNum('mob')), pn = inp('', 'PIN (اختیاری)', 'password');
      return section('سیم‌کارت‌ها', 'هر سیم‌کارت شماره، IMSI (۴۳۲ = ایران)، کد PUK، اعتبار (دقیقهٔ تماس خروجی) و رمز PIN دارد. سه PIN اشتباه سیم‌کارت را قفل می‌کند؛ با PUK باز می‌شود. وقتی اعتبار صفر شود تماس خروجی قطع و ممنوع است (تماس ورودی رایگان).',
        h('div', { class: 'etable' }, T.sims.map(simCard)), h('h4', null, 'صدور سیم‌کارت تازه'), field('شماره', nu), sl('اعتبار اولیه', 0, 120, 1, smF.credit, (v) => v + ' دقیقه', (v) => { smF.credit = v; }), field('PIN', pn),
        BZ.btn('➕ صدور سیم‌کارت', () => { const r = T.addSim({ num: nu.value, credit: smF.credit, pin: pn.value }); if (!fail(r)) { BZ.toast('صادر شد: ' + r.sim.num); rebuild(); } }, 'go'));
    }
    function cellCard(cl) {
      const nm = inp(cl.name, 'نام برج'), info = h('div', { class: 'tp-line' });
      nm.addEventListener('change', () => { T.setCell(cl.id, { name: nm.value }); });
      live.push(() => { const g = T.rt.cells[cl.id], who = T.eps.filter((e) => e.cell === cl.id).map((e) => e.num); info.textContent = (cl.off ? 'خاموش' : 'برد مؤثر ≈ ' + T.coverageR(cl).toFixed(1) + ' km') + ' • موقعیت ' + cl.x.toFixed(0) + '،' + cl.y.toFixed(0) + (g ? ' • ' + (g.bg + g.use) + '/' + g.N + ' کانال' : '') + ' • متصل: ' + (who.join('، ') || '—'); });
      return h('details', { class: 'tp-card' }, h('summary', null, h('b', null, cl.name), h('span', { class: 'tp-st' }, (cl.off ? 'خاموش • ' : '') + cl.power.toFixed(2) + ' kW' + (cl.custom ? ' • افزوده' : ''))), field('نام', nm),
        BZ.toggle('برج روشن', !cl.off, (v) => { T.setCell(cl.id, { off: !v }); }),
        sl('توان فرستنده', 0.05, 2, 0.05, cl.power, (v) => v.toFixed(2) + ' kW', (v) => T.setCell(cl.id, { power: v })),
        sl('کانال‌های مکالمه (TCH)', 2, 16, 1, cl.tch, (v) => v + ' کانال', (v) => T.setCell(cl.id, { tch: v })),
        sl('ترافیک پایهٔ جمعیت', 0, 10, 0.1, cl.apk, (v) => v.toFixed(1) + ' ارلانگ', (v) => T.setCell(cl.id, { apk: v })), info,
        cl.custom ? BZ.btn('🗑 حذف برج', () => { if (!fail(T.removeCell(cl.id))) rebuild(); }, 'rec') : h('span'));
    }
    function secCells() {
      const nm = inp('', 'نام برج');
      return section('دکل‌های مخابراتی', 'توان فرستنده برد را عوض می‌کند (قانون فاصله + نویز اتر). کانال‌های کمتر یعنی مسدودی بیشتر در ساعت شلوغی. موقعیت برج را روی «نقشه» با کشیدن عوض کنید.',
        h('div', { class: 'etable' }, W.cells.map(cellCard)),
        h('h4', null, 'نصب برج تازه'), field('نام', nm), sl('توان', 0.05, 2, 0.05, ceF.power, (v) => v.toFixed(2) + ' kW', (v) => { ceF.power = v; }), sl('کانال‌ها', 2, 16, 1, ceF.tch, (v) => v + ' کانال', (v) => { ceF.tch = v; }), dist(ceF), ang(ceF),
        BZ.btn('➕ نصب برج', () => { const r = T.addCell({ name: nm.value, power: ceF.power, tch: ceF.tch, dist: ceF.dist, ang: ceF.ang }); BZ.toast('برج نصب شد: ' + r.cl.name); rebuild(); }, 'go'),
        h('h4', null, 'آستانه‌های شبکه (برای همهٔ برج‌ها)'),
        sl('آستانهٔ ثبت‌نام', 0.05, 0.5, 0.01, T.ex.att, (v) => Math.round(v * 100) + '٪', (v) => T.setEx('att', v)),
        sl('آستانهٔ از دست دادن شبکه', 0.02, 0.4, 0.01, T.ex.lose, (v) => Math.round(v * 100) + '٪', (v) => T.setEx('lose', v)),
        sl('حاشیهٔ هندآور (هیسترزیس)', 0, 0.3, 0.01, T.ex.hom, (v) => Math.round(v * 100) + '٪', (v) => T.setEx('hom', v)),
        h('p', { class: 'note' }, 'هیسترزیس کم ⇒ پینگ‌پونگ بین دو برج؛ زیاد ⇒ موبایل زیادی به برج ضعیف می‌چسبد.'));
    }
    function rebuild() { live = []; sig = sigNow(); host.replaceChildren(secFixed(), secMobile(), secSims(), secCells()); }
    rebuild();
    return { el: host, paint() { if (sigNow() !== sig) rebuild(); live.forEach((f) => f()); } };
  }

  // ================= گزارش تماس =================
  function cdrPane() {
    const tbody = h('div', { class: 'etable' }), logEl = h('div', { class: 'tp-log' });
    let lastK = '';
    const el = h('div', null,
      section('گزارش تماس‌ها (CDR)', 'هر تماس پس از پایان اینجا ثبت می‌شود: ساعت جهان، مبدأ، مقصد، نوع، مدت و علت پایان.', tbody, h('div', { class: 'r-ctrl' }, BZ.btn('ثبت در دفتر', () => BZ.notebook.add('گزارش تماس‌های مخابرات', T.cdr.slice(0, 20).map((c) => ({ t: c.t, a: c.a, b: c.b, kind: c.kind, dur: +c.dur.toFixed(1), out: c.out })))), BZ.btn('پاک‌کردن', () => { T.cdr.length = 0; }))),
      section('رویدادهای مرکز', null, logEl));
    return {
      el,
      paint() {
        const k = T.cdr.length + '|' + (T.cdr[0] ? T.cdr[0].t + T.cdr[0].dur : '') + '|' + T.log.length + '|' + (T.log[0] ? T.log[0].msg : ''); if (k === lastK) return; lastK = k;
        tbody.replaceChildren(...(T.cdr.length ? T.cdr.slice(0, 25).map((c) => h('div', { class: 'erow' }, h('span', null, c.t + ' • ' + c.a + ' ← ' + c.b), h('b', null, (KIND[c.kind] || c.kind) + ' • ' + mmss(c.dur) + ' • ' + (OUT[c.out] || c.out)))) : [h('div', { class: 'note' }, 'هنوز تماسی ثبت نشده.')]));
        logEl.textContent = T.log.slice(0, 30).map((l) => l.t + '  ' + l.msg).join('\n');
      },
    };
  }

  // ================= قاب اصلی =================
  BZ.telPanel = function () {
    const tabs = [['phones', '📞 گوشی‌ها', phonesPane], ['exch', '🏢 مرکز', exchangePane], ['map', '🗺 نقشه', mapPane], ['build', '🛠 ساخت', builderPane], ['meas', '📈 اندازه‌گیری', measurePane], ['cdr', '📒 گزارش', cdrPane]];
    const nav = h('div', { class: 'labnav' }), host = h('div', { class: 'labhost' }), made = {};
    let cur = BZ.store.get('teltab', 'phones');
    function open(id) {
      cur = id; BZ.store.set('teltab', id); host.innerHTML = '';
      if (!made[id]) made[id] = tabs.find((t) => t[0] === id)[2](); host.append(made[id].el); Array.from(nav.children).forEach((b) => b.classList.toggle('on', b._id === id));
    }
    tabs.forEach(([id, name]) => { const b = h('button', { type: 'button', class: 'segb', onclick: () => open(id) }, name); b._id = id; nav.append(b); });
    open(tabs.some((t) => t[0] === cur) ? cur : 'phones');
    const root = h('div', { class: 'lab tel' }, nav, host);
    root.paint = (now) => { const p = made[cur]; if (p && p.paint) p.paint(now); };
    return root;
  };
})();
