/* telecom.js — مخابرات: مرکز تلفن، سیم مسی، گوشی قرصی (پالس) و دکمه‌ای (DTMF)، موبایل با برج‌های سلولی.
   همه‌چیز درون برنامه شبیه‌سازی می‌شود؛ هیچ تماس واقعی، میکروفن یا شبکه‌ای در کار نیست.
   فیزیک‌ها:
   • خط مسی: مقاومت حلقه 2ρL، جریان حلقه I = V/(R_line + R_phone + R_feed) (آستانهٔ تشخیص ≈ ۱۰ میلی‌آمپر)، تضعیف خط RC: α = √(ωR'C/2)
     (با فرکانس زیاد می‌شود ⇒ صدا خفه‌تر می‌شود)، ولتاژ زنگ ۷۵ ولت/۲۵ هرتز که روی خط بلند افت می‌کند.
   • سیگنالینگ: قرص با پالس‌های قطع/وصل ۱۰ پالس بر ثانیه (۶۰٪ قطع) و شمارنده با فیلتر مدت؛ دکمه‌ای با دو آهنگ همزمان و دیکودر Goertzel.
   • مرکز: باتری ۴۸ ولت، ثبت‌کنندهٔ ارقام، ژانکتورها، دستهٔ بین‌شهری با تأخیر کابل/مایکروویو/ماهواره، بوق‌های ۴۲۵ هرتز.
   • موبایل: برج‌ها با همان مدل انتشار اتر (باند CELL)، ثبت‌نام، هندآور با هیسترزیس، کانال‌های محدود، ترافیک پس‌زمینه و فرمول ارلانگ B.
   • صدا: مسیر بالا/پایین هر گوشی (باند ۳۰۰–۳۴۰۰ هرتز، تضعیف خط، همهمه، تأخیر، پژواک هیبرید، قطع‌شدگی موبایل) روی Web Audio. */
(function () {
  'use strict';
  const BZ = window.BZ, W = BZ.world, clamp = BZ.clamp;
  const nowS = () => performance.now() / 1000;
  const faNum = (n) => (BZ.pyr ? BZ.pyr.faNum(Math.max(0, Math.round(n))) : String(n));

  // ---------- ثابت‌های فیزیکی ----------
  const ROUTE = 1.25;                                        // طول کابل ≈ ۱٫۲۵ × فاصلهٔ مستقیم
  const GAUGES = { '0.4': 137, '0.5': 89, '0.6': 62, '0.9': 27.5 };   // Ω بر کیلومتر برای هر رشته (مس)
  const C_KM = 50e-9;                                        // F/km بین دو رشته
  const R_PHONE = 300, R_FEED = 400, I_MIN = 10;             // Ω، Ω، mA
  const Z_BELL = 8000, R_RSRC = 400, V_RING = 75, V_BELL_MIN = 40;
  const HOLD = 90;                                           // میانگین مدت تماس‌های پس‌زمینه (s)
  const MEDIA = { cable: 0.008, microwave: 0.012, satellite: 0.27 };   // تأخیر یک‌طرفهٔ دستهٔ بین‌شهری (s)
  const TONES = {
    dial: { f: [425], cad: null, g: 0.22 }, ringback: { f: [425], cad: [1, 3], g: 0.22 }, busy: { f: [425], cad: [0.5, 0.5], g: 0.22 },
    reorder: { f: [425], cad: [0.25, 0.25], g: 0.22 }, howler: { f: [1400, 2060, 2450, 2600], cad: [0.1, 0.1], g: 0.1 }, mw: { f: [1004], cad: null, g: 0.22 },
  };
  const DTMF_L = [697, 770, 852, 941], DTMF_H = [1209, 1336, 1477, 1633];
  const KEYS = ['1', '2', '3', 'A', '4', '5', '6', 'B', '7', '8', '9', 'C', '*', '0', '#', 'D'];
  const DT = {}; KEYS.forEach((k, i) => { DT[k] = [Math.floor(i / 4), i % 4]; });
  const SVC = { '100': 'ساعت گویا', '101': 'گزارش اتر', '102': 'رادیو تلفنی', '103': 'آزمون پژواک', '104': 'آزمون خط (۱۰۰۴ هرتز)' };
  const PERS = { '501': { name: 'علی', f0: 135, vt: 1.1 }, '502': { name: 'مینا', f0: 225, vt: 0.93 } };
  const REPLIES = ['بله، صدای شما را خوب می‌شنوم.', 'خط امروز کمی نویز دارد، نه؟', 'راستش تأخیر صدا را هم حس می‌کنم.', 'باشه، حتماً. ممنون که تماس گرفتید.'];
  const DEF = [
    { id: 'e1', num: '2201', name: 'خانه — قرصی', kind: 'fixed', type: 'rotary', x: 47, y: 51, gauge: '0.4', f0: 140, vt: 1.05 },
    { id: 'e2', num: '2202', name: 'خانه — دکمه‌ای', kind: 'fixed', type: 'dtmf', x: 53, y: 55, gauge: '0.4', f0: 215, vt: 0.95 },
    { id: 'e3', num: '2203', name: 'دفتر دورتر', kind: 'fixed', type: 'dtmf', x: 56, y: 48, gauge: '0.5', f0: 125, vt: 1.1 },
    { id: 'm1', num: '9101', name: 'موبایل ۱', kind: 'mobile', x: 48, y: 49, f0: 190, vt: 1 },
    { id: 'm2', num: '9102', name: 'موبایل ۲', kind: 'mobile', x: 59, y: 52, f0: 230, vt: 0.92 },
  ];

  const T = (BZ.tel = {
    TONES, KEYS, SVC, PERS, GAUGES, MEDIA, DTMF_L, DTMF_H, I_MIN,
    ex: { x: 50, y: 52, name: 'مرکز مخابرات', mains: true, soc: 1, alive: true, regs: 3, jun: 4, trunkN: 3, medium: 'cable', ec: true, load: 1, svcProg: 'persian1', pps: 10, loadA: 2 },
    eps: [], by: {}, calls: [], cdr: [], log: [], rt: { cells: {}, trunk: { bg: 0, use: 0, off: 0, blk: 0, N: 3, apk: 1.8 } }, regs: { used: 0 }, dtmf: null, pers: {}, seq: 0,
  });

  // ---------- ریاضی کمکی ----------
  const gauss = () => { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const poisson = (m) => { if (m <= 0) return 0; if (m > 30) return Math.max(0, Math.round(m + Math.sqrt(m) * gauss())); const L = Math.exp(-m); let k = 0, p = 1; do { k++; p *= Math.random(); } while (p > L); return k - 1; };
  T.erlangB = function (A, N) { let b = 1; for (let k = 1; k <= N; k++) b = (A * b) / (k + A * b); return b; };
  // الگوی روزانهٔ ترافیک: اوج صبح (۱۱) و اوج شب (۲۰)
  T.profile = function (hour) { const g = (m, s) => { const d = ((hour - m + 36) % 24) - 12; return Math.exp(-(d * d) / (2 * s * s)); }; return clamp(0.12 + 0.55 * g(11, 2.2) + 0.9 * g(20, 1.8), 0.05, 1); };

  // ---------- خط مسی ----------
  const vfeed = () => (T.ex.mains ? 48 : 42 + 6 * T.ex.soc);
  const attAt = (e, f) => 8.686 * e.km * Math.sqrt(Math.PI * f * 2 * GAUGES[e.gauge] * C_KM);   // dB، α=√(ωR'C/2)
  function lineOf(e) {
    const rho = GAUGES[e.gauge], Rl = 2 * e.km * rho, I = (vfeed() * 1000) / (Rl + R_PHONE + R_FEED);
    return { km: e.km, Rl, I, att1k: attAt(e, 1000), att3k: attAt(e, 3000), Vring: V_RING * Z_BELL / (Z_BELL + Rl + R_RSRC) };
  }
  T.lineOf = lineOf; T.attAt = attAt;
  const refreshLine = (e) => { if (e.kind === 'fixed') e.km = Math.max(0.1, ROUTE * Math.hypot(e.x - T.ex.x, e.y - T.ex.y)); };
  T.info = function (e) {
    if (e.kind === 'fixed') {
      const L = lineOf(e), ok = L.I >= I_MIN;
      return Object.assign({}, L, { ok, weak: ok && L.I < 18, bell: L.Vring >= V_BELL_MIN, msg: !ok ? 'جریان حلقه کمتر از ۱۰ میلی‌آمپر؛ مرکز گوشی برداشته‌شده را تشخیص نمی‌دهد (ضخامت سیم را زیاد کنید یا خانه را نزدیک‌تر ببرید)' : L.I < 18 ? 'خط بلند: جریان کم و صدا ضعیف' : 'خط سالم' });
    }
    const q = e.q || 0; return { q, dBm: Math.round(-113 + 62 * q), bars: Math.round(q * 5), cell: e.cell, ok: !!e.cell, msg: e.on ? (e.cell ? 'ثبت‌شده در ' + (W.cells.find((c) => c.id === e.cell) || {}).name : 'بدون پوشش') : 'خاموش' };
  };

  // ---------- پالس‌گیر (قرص) ----------
  // شمارندهٔ پالس مرکز: هر قطع ۲۰ تا ۱۳۰ میلی‌ثانیه یک پالس معتبر است؛ ۲۸۰ms سکون = پایان رقم
  class PulseDec {
    constructor() { this.n = 0; this.openAt = 0; this.isOpen = false; this.bad = 0; this.lastBreak = 0; this.times = []; }
    feed(open, t) {
      if (open) { this.openAt = t; this.isOpen = true; return; }
      if (!this.isOpen) return; this.isOpen = false;
      const brk = t - this.openAt; this.lastBreak = brk;
      if (brk >= 20 && brk <= 130) { this.n++; this.times.push(t); } else this.bad++;
    }
    flush() { const n = this.n, bad = this.bad, t = this.times; this.n = 0; this.bad = 0; this.times = []; const digit = n >= 1 && n <= 10 && !bad ? (n === 10 ? 0 : n) : -1; return { digit, pulses: n, bad, rate: t.length > 1 ? (t.length - 1) / ((t[t.length - 1] - t[0]) / 1000) : 0 }; }
  }
  T.PulseDec = PulseDec;

  // ---------- دیکودر DTMF با الگوریتم Goertzel ----------
  // نمونه‌برداری ۸ کیلوهرتز، پنجرهٔ ۴۰ms؛ دامنهٔ هر آهنگ با تضعیف خط در همان فرکانس کم می‌شود (فرکانس بالا بیشتر: «twist»)
  function goertzel(x, f, fs) { const w = 2 * Math.PI * f / fs, co = 2 * Math.cos(w); let s1 = 0, s2 = 0; for (let i = 0; i < x.length; i++) { const s0 = x[i] + co * s1 - s2; s2 = s1; s1 = s0; } return Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - co * s1 * s2)) * 2 / x.length; }
  T.dtmfDecode = function (e, key, noiseOverride) {
    const rc = DT[key]; if (!rc) return { ok: false, reason: 'کلید ناشناخته', mags: [] };
    const fs = 8000, N = 320, env = W.env, fixed = e.kind === 'fixed';
    const aL = 0.5 * Math.pow(10, -(fixed ? attAt(e, DTMF_L[rc[0]]) : 0) / 20), aH = 0.5 * Math.pow(10, -(fixed ? attAt(e, DTMF_H[rc[1]]) : 0) / 20);
    const sg = noiseOverride != null ? noiseOverride : 0.008 + 0.04 * env.noise + 0.08 * env.interference * (fixed ? e.km / 5 : 0.4), hum = 0.05 * env.interference * (fixed ? e.km / 6 : 0.4) * (noiseOverride != null ? 0 : 1);
    const x = new Float32Array(N), fL = DTMF_L[rc[0]], fH = DTMF_H[rc[1]];
    for (let n = 0; n < N; n++) x[n] = aL * Math.sin(2 * Math.PI * fL * n / fs) + aH * Math.sin(2 * Math.PI * fH * n / fs) + sg * gauss() + hum * Math.sin(2 * Math.PI * 50 * n / fs + 1);
    const mags = DTMF_L.concat(DTMF_H).map((f) => goertzel(x, f, fs));
    const lo = mags.slice(0, 4), hi = mags.slice(4), il = lo.indexOf(Math.max.apply(null, lo)), ih = hi.indexOf(Math.max.apply(null, hi));
    const second = (a, i) => Math.max.apply(null, a.filter((_, j) => j !== i));
    const twist = 20 * Math.log10((hi[ih] + 1e-9) / (lo[il] + 1e-9));
    let ok = true, reason = 'ok';
    if (lo[il] < 0.012 || hi[ih] < 0.012) { ok = false; reason = 'سطح بسیار ضعیف'; }
    else if (second(lo, il) > lo[il] / 2 || second(hi, ih) > hi[ih] / 2) { ok = false; reason = 'نویز: آهنگ دوم هم‌تراز شد'; }
    else if (twist < -8 || twist > 4) { ok = false; reason = 'twist خارج از حد (' + twist.toFixed(1) + ' dB)'; }
    return { ok, reason, digit: ok ? KEYS[il * 4 + ih] : '', mags, twist, sent: key };
  };

  // ---------- ثبت رویداد ----------
  const log = (msg) => { T.log.unshift({ t: BZ.clockHM(W.time), msg }); if (T.log.length > 80) T.log.pop(); };
  T.logMsg = log;

  // ================= صدا (Web Audio) =================
  const ctx = () => BZ.audio.ctx;
  function ensureEp(e) {
    const c = ctx(); if (!c) return false; if (e.g) return true;
    const A = BZ.audio, g = (e.g = {});
    const G = (v) => { const n = c.createGain(); n.gain.value = v == null ? 1 : v; return n; };
    const F = (type, f) => { const n = c.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = 0.707; return n; };
    g.spk = A.speaker();
    g.tone = G(1); g.svc = G(1);   // بوق‌ها و اعلان‌ها از مرکز وارد مسیر پایین‌رو می‌شوند (پس روی خط بلند ضعیف‌تر شنیده می‌شوند)
    g.dIn = G(1); g.dHP = F('highpass', 300); g.dLP = F('lowpass', 3400); g.dAtt = G(1); g.dDly = c.createDelay(1); g.dMix = G(1); g.dOut = G(0);
    g.tone.connect(g.dIn); g.svc.connect(g.dIn);
    g.dIn.connect(g.dHP); g.dHP.connect(g.dLP); g.dLP.connect(g.dAtt); g.dAtt.connect(g.dDly); g.dDly.connect(g.dMix); g.dMix.connect(g.dOut); g.dOut.connect(g.spk);
    g.nz = G(0); g.hum = G(0); const pn = A.noiseLoop('pink'); pn.connect(g.nz); g.nz.connect(g.dMix);
    const ho = c.createOscillator(); ho.frequency.value = 50; ho.connect(g.hum); g.hum.connect(g.dMix); ho.start();
    g.uIn = G(1); g.uHP = F('highpass', 300); g.uLP = F('lowpass', 3400); g.uAtt = G(1); g.uDly = c.createDelay(1); g.uOut = G(1);
    g.uIn.connect(g.uHP); g.uHP.connect(g.uLP); g.uLP.connect(g.uAtt); g.uAtt.connect(g.uDly); g.uDly.connect(g.uOut);
    g.echo = G(0); g.dDly.connect(g.echo); g.echo.connect(g.uIn);   // نشتی هیبرید: صدای دریافتی کمی به مسیر ارسال برمی‌گردد
    g.side = G(0); g.uIn.connect(g.side); g.side.connect(g.dMix);   // صدای جانبی (sidetone)
    return true;
  }
  const active = (e) => (e.kind === 'fixed' ? e.offhook : ['calling', 'talk', 'svc', 'ann', 'busy', 'reorder'].includes(e.st));
  function applyLine(e) {
    const g = e.g; if (!g) return; const c = ctx(), t0 = c.currentTime, env = W.env, set = (p, v) => p.setTargetAtTime(v, t0, 0.03);
    let att1k, fc = 3400, noise, hum = 0, dly;
    if (e.kind === 'fixed') {
      const L = lineOf(e); att1k = L.att1k;
      const X = Math.max(0.3, att1k * (Math.sqrt(3.4) - 1));   // افت اضافهٔ ۳٫۴kHz نسبت به ۱kHz (قانون √f)
      fc = clamp(3400 / Math.pow(Math.pow(10, X / 10) - 1, 0.25), 900, 3400);
      noise = 0.003 + 0.03 * env.noise * (L.km / 8); hum = 0.07 * env.interference * (L.km / 6); dly = 0.0003;
    } else { const q = e.q || 0; att1k = 1 + (1 - q) * 8; noise = 0.004 + (1 - q) * 0.05; dly = 0.05; }
    const gain = Math.pow(10, -att1k / 20), on = active(e);
    [g.dAtt, g.uAtt].forEach((n) => set(n.gain, gain)); [g.dLP, g.uLP].forEach((n) => set(n.frequency, fc));
    g.dDly.delayTime.value = dly; g.uDly.delayTime.value = dly;
    set(g.nz.gain, on ? noise : 0); set(g.hum.gain, on ? hum : 0);
    set(g.dOut.gain, on ? e.vol * 1.5 : 0); set(g.echo.gain, T.ex.ec ? 0 : (e.kind === 'fixed' ? 0.07 : 0.04)); set(g.side.gain, on && e.st === 'talk' ? 0.1 : 0);
  }
  function toneSet(e, name, epoch) {
    toneStop(e); if (!name || !ensureEp(e)) return;
    const c = ctx(), sp = TONES[name], out = c.createGain(); out.gain.value = 0;
    const oscs = sp.f.map((f) => { const o = c.createOscillator(); o.frequency.value = f; o.connect(out); o.start(); return o; });
    out.connect(e.g.tone);
    e.tg = { out, oscs, sp, t: Math.max(epoch || 0, c.currentTime + 0.01), i: 0, started: false };
    toneSched(e);
  }
  function toneSched(e) {
    const tg = e.tg; if (!tg) return; const c = ctx(), until = c.currentTime + 0.9;
    if (!tg.sp.cad) { if (!tg.started) { tg.out.gain.setTargetAtTime(tg.sp.g, tg.t, 0.004); tg.started = true; } return; }
    while (tg.t < until) { tg.out.gain.setTargetAtTime(tg.i % 2 === 0 ? tg.sp.g : 0, tg.t, 0.004); tg.t += tg.sp.cad[tg.i % 2]; tg.i++; }
  }
  function toneStop(e) {
    const tg = e.tg; if (!tg) return; e.tg = null; const c = ctx(); if (!c) return;
    try { tg.out.gain.cancelScheduledValues(0); tg.out.gain.setTargetAtTime(0, c.currentTime, 0.004); } catch (x) { /* ok */ }
    setTimeout(() => { tg.oscs.forEach((o) => { try { o.stop(); } catch (x) { /* ok */ } }); try { tg.out.disconnect(); } catch (x) { /* ok */ } }, 80);
  }
  const ringLevel = (e) => (e.kind === 'fixed' ? (lineOf(e).Vring < V_BELL_MIN ? 0 : clamp((lineOf(e).Vring - 30) / 45, 0, 1) * 0.55) : 0.5);
  function bell(c, dest, t) {   // زنگ مکانیکی: سه آهنگ فلزی با تعدیل دامنهٔ ۲۵ هرتز، ۱ ثانیه روشن
    const env = c.createGain(); env.gain.setValueAtTime(0, t); env.gain.linearRampToValueAtTime(1, t + 0.01); env.gain.setValueAtTime(1, t + 0.95); env.gain.linearRampToValueAtTime(0, t + 1.0);
    const am = c.createGain(); am.gain.value = 0.5; const lfo = c.createOscillator(), lg = c.createGain(); lfo.type = 'square'; lfo.frequency.value = 25; lg.gain.value = 0.5; lfo.connect(lg); lg.connect(am.gain);
    [1380, 1960, 2750].forEach((f, i) => { const o = c.createOscillator(), og = c.createGain(); o.frequency.value = f; og.gain.value = [0.5, 0.35, 0.15][i]; o.connect(og); og.connect(am); o.start(t); o.stop(t + 1.05); });
    lfo.start(t); lfo.stop(t + 1.05); am.connect(env); env.connect(dest);
  }
  function melody(c, dest, t) { [88, 91, 95, 91, 88, 91, 95, 100].forEach((m, i) => BZ.synth.play(c, dest, { m, v: 'lead', d: 0.28, g: 0.35 }, t + i * 0.15, 0.5, 1)); }
  function ringStart(e, epoch) {
    ringStop(e); e.rg = { t: epoch || 0, bus: null }; const c = ctx(); if (!c || !ensureEp(e)) return;
    const bus = c.createGain(); bus.gain.value = ringLevel(e); bus.connect(e.g.spk); e.rg.bus = bus; e.rg.t = Math.max(epoch || 0, c.currentTime + 0.02); ringSched(e);
  }
  function ringSched(e) {
    const r = e.rg; if (!r || !r.bus) return; const c = ctx(), until = c.currentTime + 0.9;
    while (r.t < until) { if (e.kind === 'fixed') bell(c, r.bus, r.t); else melody(c, r.bus, r.t); r.t += 4; }
  }
  function ringStop(e) {
    const r = e.rg; e.rg = null; if (!r || !r.bus || !ctx()) return;
    try { r.bus.gain.cancelScheduledValues(0); r.bus.gain.setTargetAtTime(0, ctx().currentTime, 0.01); } catch (x) { /* ok */ }
    setTimeout(() => { try { r.bus.disconnect(); } catch (x) { /* ok */ } }, 1500);
  }
  function click(e, v) {
    const c = ctx(); if (!c || !ensureEp(e)) return; const s = c.createBufferSource(), gn = c.createGain(), f = c.createBiquadFilter(), t0 = c.currentTime;
    s.buffer = BZ.audio.nbuf; f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 1.2; gn.gain.setValueAtTime(v || 0.5, t0); gn.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.012);
    s.connect(f); f.connect(gn); gn.connect(e.g.spk); s.start(t0, Math.random(), 0.03);
  }
  function beep(e, fs, ms) {
    const c = ctx(); if (!c || !ensureEp(e)) return; const gn = c.createGain(), t0 = c.currentTime, d = (ms || 70) / 1000;
    gn.gain.setValueAtTime(0.0001, t0); gn.gain.linearRampToValueAtTime(0.16, t0 + 0.005); gn.gain.setValueAtTime(0.16, t0 + d); gn.gain.linearRampToValueAtTime(0.0001, t0 + d + 0.01); gn.connect(e.g.spk);
    fs.forEach((f) => { const o = c.createOscillator(); o.frequency.value = f; o.connect(gn); o.start(t0); o.stop(t0 + d + 0.03); });
  }
  const voiceBuf = (c, who, text) => BZ.speech.buffer(c, { t: text, sp: 1, f0: who.f0 || 150, vt: who.vt || 1, em: 'neutral' });
  const speakDur = (text) => { try { return BZ.speech.plan(text, 1).dur; } catch (x) { return text.length * 0.08; } };
  function playBuf(c, buf, bus, gain) { const s = c.createBufferSource(), gn = c.createGain(); s.buffer = buf; gn.gain.value = gain; s.connect(gn); gn.connect(bus); s.start(c.currentTime + 0.03); s.onended = () => { try { gn.disconnect(); } catch (x) { /* ok */ } }; return s; }
  function stopSrcs(e) { (e.srcs || []).forEach((s) => { try { s.stop(); } catch (x) { /* ok */ } }); e.srcs = []; }
  // پخش یک جمله از «مرکز» روی خط گوشی e (اعلان‌ها). مدت جمله را برمی‌گرداند.
  function exSay(e, text) {
    const d = speakDur(text), c = ctx(); if (c && ensureEp(e)) { (e.srcs = e.srcs || []).push(playBuf(c, voiceBuf(c, { f0: 200, vt: 1 }, text), e.g.svc, 0.85)); }
    return d;
  }

  // ================= حالت و مسیریابی =================
  function setSt(e, st, tone, epoch) { e.st = st; e.tok = (e.tok || 0) + 1; e.stT = nowS(); e.tone = tone || null; toneSet(e, tone || null, epoch); if (st === 'idle') ringStop(e); }
  const isMobile = (e) => e.kind === 'mobile';
  function freeReg(e) { if (e.reg) { e.reg = false; T.regs.used = Math.max(0, T.regs.used - 1); } }
  function tchTake(e) { const rt = T.rt.cells[e.cell]; if (!rt) return false; rt.off++; if (rt.bg + rt.use >= rt.N) { rt.blk++; return false; } rt.use++; e.tch = e.cell; return true; }
  function tchFree(e) { if (e.tch) { const rt = T.rt.cells[e.tch]; if (rt) rt.use = Math.max(0, rt.use - 1); e.tch = null; } }
  function trunkTake() { const rt = T.rt.trunk; rt.N = T.ex.trunkN; rt.off++; if (rt.bg + rt.use >= rt.N) { rt.blk++; return false; } rt.use++; return true; }
  const after = (e, ms, fn) => { const k = e.tok; setTimeout(() => { if (e.tok === k) fn(); }, ms); };
  function newCall(kind, a, b) { const c = { id: ++T.seq, kind, a, b, phase: 'ring', t0: performance.now(), wt0: W.time, ans: 0, svc: null, nodes: [], trunk: false, tr: [], pers: null, persona: null, srcs: [] }; T.calls.push(c); return c; }
  const peer = (c, e) => (c.a === e ? c.b : c.a);
  const peerName = (c, e) => { if (!c) return ''; if (c.kind === 'svc') return c.svc + ' — ' + SVC[c.svc]; if (c.pers) return c.pers.num + ' — ' + c.pers.name; const p = peer(c, e); return p ? p.num + ' — ' + p.name : ''; };
  T.peerName = peerName;

  function analyze(d) {
    if (!d) return { k: 'need' };
    const c0 = d[0];
    if (c0 === '1') { if (d.length < 3) return { k: 'need' }; return SVC[d.slice(0, 3)] ? { k: 'svc', n: d.slice(0, 3) } : { k: 'bad' }; }
    if (c0 === '2' || c0 === '9') { if (d.length < 4) return { k: 'need' }; const e = T.by[d.slice(0, 4)]; return e && e.kind === (c0 === '2' ? 'fixed' : 'mobile') ? { k: c0 === '2' ? 'loc' : 'mob', e } : { k: 'bad' }; }
    if (c0 === '0') { if (d.length >= 3 && d.slice(1, 3) !== '41') return { k: 'bad' }; if (d.length < 6) return { k: 'need' }; const p = T.pers[d.slice(0, 6)]; return p ? { k: 'trk', p } : { k: 'bad' }; }
    return { k: 'bad' };
  }
  T.analyze = analyze;

  function wire(c) {
    const cx = ctx(); if (!cx || !c.a || !c.b) return; ensureEp(c.a); ensureEp(c.b);
    const dl = 0.002 + (c.trunk ? MEDIA[T.ex.medium] : 0), d1 = cx.createDelay(1), d2 = cx.createDelay(1); d1.delayTime.value = dl; d2.delayTime.value = dl;
    c.a.g.uOut.connect(d1); d1.connect(c.b.g.dIn); c.b.g.uOut.connect(d2); d2.connect(c.a.g.dIn); c.nodes = [d1, d2];
  }
  function unwire(c) { (c.nodes || []).forEach((n) => { try { n.disconnect(); } catch (x) { /* ok */ } }); c.nodes = []; [c.a, c.b].forEach((e) => { if (e && e.g) { try { e.g.uOut.disconnect(); } catch (x) { /* ok */ } } }); }

  function release(c, why, who) {
    if (c.done) return; c.done = true;
    unwire(c); if (c.player) { try { c.player.stop(); } catch (x) { /* ok */ } c.player = null; }
    (c.srcs || []).forEach((s) => { try { s.stop(); } catch (x) { /* ok */ } });
    if (c.trunk) { const rt = T.rt.trunk; rt.use = Math.max(0, rt.use - 1); }
    T.calls = T.calls.filter((x) => x !== c);
    const dur = c.ans ? (performance.now() - c.ans) / 1000 : 0;
    T.cdr.unshift({ t: BZ.clockHM(c.wt0), a: c.a ? c.a.num : '', b: c.kind === 'svc' ? c.svc : c.pers ? c.pers.num : c.b ? c.b.num : '', kind: c.kind, dur, out: why }); if (T.cdr.length > 60) T.cdr.pop();
    [c.a, c.b].forEach((e) => {
      if (!e) return; if (e.call === c) e.call = null; stopSrcs(e); tchFree(e);
      if (e === who) return;
      if (e.st === 'ringing') { ringStop(e); setSt(e, 'idle', null); return; }
      if (isMobile(e)) { if (['talk', 'calling', 'svc', 'ann'].includes(e.st)) { setSt(e, 'busy', 'busy'); } }
      else if (e.offhook) setSt(e, 'busy', 'busy');
    });
    if (c.a && c.a.st === 'calling' && why === 'noanswer') setSt(c.a, 'busy', 'busy');
    log('پایان تماس ' + (c.a ? c.a.num : '') + ' ← ' + (c.kind === 'svc' ? c.svc : c.pers ? c.pers.num : c.b ? c.b.num : '') + ' (' + why + ', ' + dur.toFixed(0) + 'ث)');
  }
  T.release = release;

  function congest(a, text) {
    freeReg(a); log('ازدحام: ' + text);
    if (isMobile(a)) return announceEnd(a, text); setSt(a, 'reorder', 'reorder');
  }
  function announceEnd(e, text) { tchFree(e); setSt(e, 'ann', null); const d = exSay(e, text); after(e, d * 1000 + 500, () => setSt(e, 'idle', null)); }
  function intercept(a, text) {
    freeReg(a); log('اعلان مرکز برای ' + a.num + ': ' + text);
    if (isMobile(a)) return announceEnd(a, text);
    setSt(a, 'ann', null); const d = exSay(a, text); after(a, d * 1000 + 500, () => setSt(a, 'reorder', 'reorder'));
  }
  function startService(a, n) {
    freeReg(a);
    if (T.calls.length >= T.ex.jun) return congest(a, 'همهٔ مدارهای مرکز اشغال‌اند');
    const c = newCall('svc', a, null); c.svc = n; c.phase = 'talk'; c.ans = performance.now(); a.call = c; setSt(a, 'svc', n === '104' ? 'mw' : null);
    log(a.num + ' ← سرویس ' + n);
    const cx = ctx();
    const loop = (fn) => { const run = () => { if (c.done || a.call !== c) return; const d = fn(); setTimeout(run, d * 1000 + 3500); }; setTimeout(run, 400); };
    if (n === '100') loop(() => { const h = Math.floor(W.hour()), m = Math.floor((W.time / 60) % 60); return exSay(a, m === 0 ? 'ساعت ' + faNum(h) + ' است.' : 'ساعت ' + faNum(h) + ' و ' + faNum(m) + ' دقیقه است.'); });
    else if (n === '101') loop(() => { const e = W.env; return exSay(a, 'گزارش اتر. نویز جوی ' + faNum(e.noise * 100) + ' درصد، تداخل صنعتی ' + faNum(e.interference * 100) + ' درصد، چندمسیری ' + faNum(e.multipath * 100) + ' درصد. ' + (W.isNight() ? 'شب است.' : 'روز است.')); });
    else if (n === '102' && cx && ensureEp(a)) { try { c.player = BZ.makePlayer(cx, W.program(T.ex.svcProg), a.g.svc, { t0: W.time, quality: () => 1, tag: 'tel' }); } catch (x) { log('خطا در رادیو تلفنی: ' + x.message); } }
    else if (n === '103' && cx && ensureEp(a)) { const dl = cx.createDelay(2); dl.delayTime.value = 1.2; a.g.uOut.connect(dl); dl.connect(a.g.dIn); c.nodes = [dl]; }
  }
  function route(a, r) {
    freeReg(a);
    if (!T.ex.alive) { setSt(a, 'dead', null); return; }
    if (r.k === 'bad') return intercept(a, 'شمارهٔ گرفته‌شده موجود نیست. لطفاً شماره را بررسی کنید.');
    if (r.k === 'svc') return startService(a, r.n);
    if (T.calls.length >= T.ex.jun) return congest(a, 'همهٔ مدارهای مرکز اشغال‌اند');
    const cx = ctx(), epoch = cx ? cx.currentTime + 0.12 : 0;
    if (r.k === 'trk') {
      if (!trunkTake()) return congest(a, 'دستهٔ بین‌شهری پر است');
      const c = newCall('trk', a, null); c.trunk = true; c.pers = { num: r.p.num, name: r.p.name, f0: r.p.f0, vt: r.p.vt }; c.persona = { ansAt: nowS() + 3 + Math.random() * 5, n: 0, last: 0, replyAt: 0, prompts: 0, bye: false };
      a.call = c; setSt(a, 'calling', 'ringback', epoch); log(a.num + ' ← ' + r.p.num + ' (بین‌شهری)'); return;
    }
    const b = r.e;
    if (b === a) return setSt(a, 'busy', 'busy');
    if (r.k === 'mob' && (!b.on || !b.cell)) return intercept(a, 'مشترک مورد نظر در دسترس نیست.');
    if (b.st !== 'idle') { log(b.num + ' اشغال است'); return setSt(a, 'busy', 'busy'); }
    if (r.k === 'mob' && !tchTake(b)) return intercept(a, 'شبکهٔ موبایل شلوغ است؛ مشترک در دسترس نیست.');
    const c = newCall(r.k, a, b); a.call = c; b.call = c; c.epoch = epoch;
    setSt(a, 'calling', 'ringback', epoch); setSt(b, 'ringing', null); ringStart(b, epoch); log(a.num + ' ← ' + b.num + (r.k === 'mob' ? ' (موبایل)' : ''));
  }
  function digitIn(e, d) {
    if (e.st === 'dialtone') setSt(e, 'dialing', null);
    if (e.st !== 'dialing') return;
    e.dial += d; e.dialAt = nowS();
    const r = analyze(e.dial); if (r.k !== 'need') route(e, r);
  }
  function answerPersona(c) {
    const a = c.a; c.phase = 'talk'; c.ans = performance.now(); toneStop(a); setSt(a, 'talk', null); c.persona.last = nowS();
    setTimeout(() => { if (!c.done) personaSay(c, 'بله؟ بفرمایید.'); }, 500); log(c.pers.name + ' جواب داد');
  }
  function personaSay(c, text) {
    const a = c.a, cx = ctx(), d = speakDur(text); c.persona.speakUntil = nowS() + d; c.persona.last = nowS() + d; c.tr.push({ who: c.pers.name, text });
    if (cx && ensureEp(a)) { const dl = cx.createDelay(1); dl.delayTime.value = 0.002 + MEDIA[T.ex.medium]; dl.connect(a.g.dIn); const s = playBuf(cx, voiceBuf(cx, c.pers, text), dl, 0.85); c.srcs.push(s); setTimeout(() => { try { dl.disconnect(); } catch (x) { /* ok */ } }, d * 1000 + 800); }
    return d;
  }

  // ================= کنش‌های کاربر =================
  T.lift = function (e) {
    if (e.kind !== 'fixed' || e.offhook) return;
    e.offhook = true; click(e, 0.6); e.loop.push({ t: performance.now(), open: false });
    if (!T.ex.alive || lineOf(e).I < I_MIN) { setSt(e, 'dead', null); return; }
    if (e.st === 'ringing' && e.call) { T.answer(e); return; }
    if (T.regs.used >= T.ex.regs) { setSt(e, 'reorder', 'reorder'); log('ثبت‌کنندهٔ ارقام آزاد نبود (' + e.num + ')'); return; }
    T.regs.used++; e.reg = true; e.dial = ''; e.dialAt = nowS(); e.pd = new PulseDec(); setSt(e, 'dialtone', 'dial');
  };
  T.answer = function (e) {
    const c = e.call; if (!c || c.done || e.st !== 'ringing') return;
    if (e.kind === 'fixed' && !e.offhook) { T.lift(e); return; }
    ringStop(e); c.phase = 'talk'; c.ans = performance.now(); setSt(e, 'talk', null);
    if (c.a) { toneStop(c.a); setSt(c.a, 'talk', null); } wire(c); log(e.num + ' جواب داد');
  };
  T.hang = function (e) {
    if (e.kind === 'fixed') { if (!e.offhook) return; e.offhook = false; click(e, 0.6); e.loop.push({ t: performance.now(), open: true }); }
    else if (e.st === 'idle') return;
    freeReg(e); e.dial = ''; if (isMobile(e)) e.entry = '';
    if (e.rot) { e.rot.cancel = true; e.rot = null; }
    const c = e.call; if (c) release(c, e.st === 'ringing' ? 'declined' : 'hangup', e);
    tchFree(e); stopSrcs(e); setSt(e, 'idle', null);
  };
  T.press = function (e, k) {
    if (isMobile(e)) { if (e.on && (e.st === 'idle') && /[0-9]/.test(k) && e.entry.length < 12) { e.entry += k; beep(e, [DTMF_L[DT[k][0]], DTMF_H[DT[k][1]]], 60); } return; }
    if (!e.offhook || e.type !== 'dtmf' || !DT[k]) return;
    beep(e, [DTMF_L[DT[k][0]], DTMF_H[DT[k][1]]], 80);
    if (e.st !== 'dialtone' && e.st !== 'dialing') return;
    const r = T.dtmfDecode(e, k); T.dtmf = Object.assign({ e: e.id, at: nowS() }, r);
    if (!r.ok) { log('DTMF رد شد (' + e.num + '): ' + r.reason); return; }
    if (/[0-9]/.test(r.digit)) digitIn(e, r.digit);
  };
  T.mobileClear = function (e) { if (isMobile(e) && e.st === 'idle') e.entry = e.entry.slice(0, -1); };
  T.mobilePower = function (e, on) {
    if (!isMobile(e)) return; if (!on && e.st !== 'idle') T.hang(e);
    e.on = !!on; e.cell = null; e.q = 0; if (on) reselect(e); log(e.num + (on ? ' روشن شد' : ' خاموش شد')); T.save();
  };
  T.mobileDial = function (e) {
    if (!isMobile(e) || !e.on || e.st !== 'idle' || !e.entry) return;
    if (!e.cell) { log(e.num + ': بدون پوشش'); e.note = 'بدون پوشش'; e.noteT = nowS(); return; }
    if (!T.ex.alive) { e.note = 'مرکز قطع است'; e.noteT = nowS(); return; }
    if (!tchTake(e)) { log(e.num + ': کانال برج ' + e.cell + ' آزاد نبود'); e.dial = e.entry; announceEnd(e, 'شبکه مشغول است؛ بعداً تماس بگیرید.'); return; }
    e.dial = e.entry; setSt(e, 'dialing', null);
    const r = analyze(e.entry); route(e, r.k === 'need' ? { k: 'bad' } : r);
  };
  // قرص شماره‌گیر: بادشدن (کاربر قرص را می‌چرخاند) و بازگشت با گاورنر ۱۰ پالس بر ثانیه؛ قطع/وصل حلقه روی خط
  T.dialRotary = function (e, n) {
    if (e.kind !== 'fixed' || e.type !== 'rotary' || !e.offhook || e.rot || (e.st !== 'dialtone' && e.st !== 'dialing')) return false;
    const m = n === 0 ? 10 : n, pps = T.ex.pps, period = 1000 / pps, brk = period * 0.6, wind = 260 + 35 * m, rot = (e.rot = { digit: n, m, t0: performance.now(), wind, ret0: performance.now() + wind, pps, cancel: false });
    const ev = (open, at) => setTimeout(() => {
      if (rot.cancel || e.rot !== rot) return;
      e.loop.push({ t: performance.now(), open }); e.pd.feed(open, performance.now());
      if (open && e.st === 'dialtone') { toneStop(e); e.st = 'dialing'; e.tok++; e.tone = null; }
      click(e, open ? 0.35 : 0.25);
    }, at);
    for (let i = 0; i < m; i++) { ev(true, wind + i * period); ev(false, wind + i * period + brk); }
    setTimeout(() => {   // ۲۸۰ms پس از آخرین پالس: رقم کامل است
      if (rot.cancel || e.rot !== rot) return; e.rot = null;
      const r = e.pd.flush(); e.pulseInfo = r;
      if (r.digit >= 0) digitIn(e, String(r.digit)); else { log('پالس نامعتبر (' + e.num + '): ' + r.pulses + ' پالس، ' + r.bad + ' نامعتبر'); e.dialAt = nowS(); }
    }, wind + (m - 1) * period + brk + 290);
    return true;
  };
  T.say = function (e, text) {
    text = String(text || '').trim().slice(0, 120); if (!text) return false;
    const c = e.call; if (!c || c.done || (e.st !== 'talk' && !(e.st === 'svc' && c.svc === '103'))) return false;
    c.tr.push({ who: e.name, text }); const cx = ctx();
    if (cx && ensureEp(e)) (e.srcs = e.srcs || []).push(playBuf(cx, voiceBuf(cx, e, text), e.g.uIn, 0.8));
    if (c.persona) c.persona.replyAt = nowS() + speakDur(text) + 1.2 + Math.random();
    return true;
  };
  T.setGauge = function (e, g) { if (GAUGES[g]) { e.gauge = g; T.save(); } };
  T.move = function (e, x, y) { e.x = clamp(x, 0, 100); e.y = clamp(y, 0, 100); refreshLine(e); };
  T.setEx = function (k, v) { T.ex[k] = v; if (k === 'trunkN') T.rt.trunk.N = v; T.save(); };

  // ================= متن وضعیت برای نمایشگر =================
  T.statusText = function (e) {
    const c = e.call, pn = peerName(c, e);
    if (isMobile(e)) {
      if (!e.on) return 'خاموش';
      if (e.note && nowS() - e.noteT < 3) return e.note;
      return { idle: e.cell ? 'آماده' + (e.entry ? ' — ' + e.entry : '') : 'بدون پوشش', dialing: 'در حال برقراری ' + e.dial, calling: 'در حال زنگ زدن… ' + pn, ringing: 'تماس ورودی: ' + (c && c.a ? c.a.num : ''), talk: 'مکالمه با ' + pn, busy: 'مشغول / پایان تماس', ann: 'اعلان شبکه', svc: 'سرویس ' + pn, reorder: 'شبکه مشغول' }[e.st] || e.st;
    }
    return { idle: 'گوشی روی دستگاه', dead: 'خط بی‌جریان؛ مرکز چیزی نمی‌شنود', dialtone: 'بوق آزاد — شماره بگیرید', dialing: 'ارقام: ' + e.dial, calling: 'بوق زنگ… ' + pn, ringing: 'زنگ می‌خورد ' + (c && c.a ? '— از ' + c.a.num : ''), talk: 'مکالمه با ' + pn, busy: 'بوق اشغال', reorder: 'بوق ازدحام / خطا', ann: 'اعلان مرکز', svc: 'سرویس ' + pn, howler: 'گوشی را بگذارید!' }[e.st] || e.st;
  };

  // ================= موبایل: ثبت‌نام و هندآور =================
  const sigs = (e) => { const env = Object.assign({}, W.env, { rx: { x: e.x, y: e.y } }), n = W.isNight(); return W.cells.map((cl) => ({ cl, s: BZ.rf.strength(cl, env, n) })); };
  function switchCell(e, id) {
    const old = e.cell;
    if (e.tch && old !== id) {   // هندآور در حین تماس: کانال تازه لازم است
      const rt = T.rt.cells[id]; if (!rt || rt.bg + rt.use >= rt.N) { log('هندآور ناموفق ' + e.num + ' (برج پر)'); rt && rt.blk++; return false; }
      rt.use++; const ro = T.rt.cells[old]; if (ro) ro.use = Math.max(0, ro.use - 1); e.tch = id; e.ho = (e.ho || 0) + 1; log('هندآور ' + e.num + ': ' + old + ' ← ' + id);
    } else if (old !== id) log(e.num + ' به ' + id + ' متصل شد');
    e.cell = id; return true;
  }
  function reselect(e) {
    if (!e.on) { e.cell = null; e.q = 0; return; }
    const S = (e.S = sigs(e)), best = S.reduce((a, b) => (b.s > a.s ? b : a)), cur = S.find((x) => x.cl.id === e.cell);
    if (!cur || cur.s < 0.12) { if (best.s >= 0.15) { if (switchCell(e, best.cl.id)) e.q = best.s; else e.q = cur ? cur.s : 0; } else { e.q = cur ? cur.s : 0; if (!e.tch) e.cell = null; } }
    else if (best.cl.id !== cur.cl.id && best.s > cur.s + 0.08) { if (switchCell(e, best.cl.id)) e.q = best.s; else e.q = cur.s; }
    else e.q = cur.s;
  }
  T.reselect = reselect;

  // ================= ساعت: منطق زمان =================
  function trafficStep(dtw) {
    const hr = W.hour(), pf = T.profile(hr) * T.ex.load, step = (g, A) => {
      const k = poisson((A / HOLD) * dtw); for (let i = 0; i < k; i++) { g.off++; if (g.bg + g.use >= g.N) g.blk++; else g.bg++; }
      const p = 1 - Math.exp(-dtw / HOLD); for (let i = g.bg; i > 0; i--) if (Math.random() < p) g.bg--;
    };
    W.cells.forEach((cl) => { const g = T.rt.cells[cl.id]; g.A = cl.apk * pf; step(g, g.A); });
    const tr = T.rt.trunk; tr.N = T.ex.trunkN; tr.A = tr.apk * pf; step(tr, tr.A);
  }
  function blackout() { T.calls.slice().forEach((c) => release(c, 'power', null)); T.eps.forEach((e) => { if (e.kind === 'fixed' && e.offhook) setSt(e, 'dead', null); else if (isMobile(e) && e.st !== 'idle') setSt(e, 'idle', null); if (e.st === 'ringing') { ringStop(e); setSt(e, 'idle', null); } }); T.regs.used = 0; T.eps.forEach((e) => { e.reg = false; }); log('قطع کامل مرکز: باتری تمام شد'); }
  function powerStep(dtw) {
    const ex = T.ex; let I = 2.0; T.eps.forEach((e) => { if (e.kind === 'fixed' && e.offhook && ex.alive) I += lineOf(e).I / 1000; }); ex.loadA = I;
    if (ex.mains) { ex.soc = Math.min(1, ex.soc + dtw / 3600 / 12); if (!ex.alive && ex.soc > 0.2) { ex.alive = true; log('مرکز دوباره برقرار شد'); } }
    else { ex.soc = Math.max(0, ex.soc - (I * dtw) / 3600 / 40); if (ex.soc < 0.06 && ex.alive) { ex.alive = false; blackout(); } }
  }

  let lastRe = 0, lastAudio = 0;
  T.tick = function (dt) {
    const t = nowS(), dtw = dt * W.speed;
    powerStep(dtw); trafficStep(dtw);
    if (t - lastRe > 0.5) { lastRe = t; T.eps.forEach((e) => { if (isMobile(e)) { reselect(e); if (e.call && e.q < 0.1) { e.lowT = (e.lowT || 0) + 0.5; if (e.lowT > 3) { log('قطع تماس ' + e.num + ': سیگنال از دست رفت'); const c = e.call; e.lowT = 0; release(c, 'drop', null); } } else e.lowT = 0; } }); }
    T.eps.forEach((e) => {
      const age = t - (e.stT || t);
      if (e.loop.length > 300) e.loop.splice(0, 150);
      if (e.kind === 'fixed') {
        if (e.st === 'dialtone' && age > 15) { freeReg(e); setSt(e, 'reorder', 'reorder'); }
        else if (e.st === 'dialing' && !e.rot && t - e.dialAt > 4.5) { freeReg(e); log('ارقام ناقص (' + e.num + '): ' + e.dial); setSt(e, 'reorder', 'reorder'); }
        else if ((e.st === 'busy' || e.st === 'reorder') && age > 25) setSt(e, 'howler', 'howler');
      } else if ((e.st === 'busy' || e.st === 'reorder') && age > 4) { T.hang(e); }
    });
    T.calls.slice().forEach((c) => {
      if (c.phase === 'ring' && performance.now() - c.t0 > 30000) { log('بی‌پاسخ ' + (c.a ? c.a.num : '')); release(c, 'noanswer', null); return; }
      if (c.persona) {
        const p = c.persona;
        if (c.phase === 'ring' && t >= p.ansAt) answerPersona(c);
        else if (c.phase === 'talk') {
          if (p.bye) { if (t > p.speakUntil + 0.6) release(c, 'persona-bye', null); }
          else if (p.replyAt && t >= p.replyAt && t >= (p.speakUntil || 0)) { p.replyAt = 0; if (p.n < REPLIES.length) personaSay(c, REPLIES[p.n++]); else { p.bye = true; personaSay(c, 'خب، فعلاً خداحافظ.'); } }
          else if (!p.replyAt && t - p.last > 14) { p.prompts++; if (p.prompts > 2) { p.bye = true; personaSay(c, 'انگار صدایی نیست. خداحافظ.'); } else personaSay(c, 'الو؟ صدایم را می‌شنوید؟'); }
        }
      }
    });
    if (BZ.audio.ctx && t - lastAudio > 0.1) { lastAudio = t; T.update(); }
  };
  // به‌روزرسانی صوتی (≈ ۱۰ بار در ثانیه)
  T.update = function () {
    const c = ctx(); if (!c) return;
    T.eps.forEach((e) => {
      if (!e.g) return; applyLine(e); toneSched(e); ringSched(e);
      if (e.rg && e.rg.bus) e.rg.bus.gain.setTargetAtTime(ringLevel(e), c.currentTime, 0.05);
      if (isMobile(e) && e.st === 'talk' && e.q < 0.45 && Math.random() < Math.pow((0.45 - e.q) / 0.45, 1.5) * 0.5) {   // قطع‌شدگی بستهٔ رادیویی
        const t0 = c.currentTime, g = Math.random() < 0.5 ? e.g.dAtt.gain : e.g.uAtt.gain, v = g.value; g.setValueAtTime(0, t0); g.setValueAtTime(v, t0 + 0.04 + Math.random() * 0.06);
      }
      if (!e.offhook && e.kind === 'fixed' && Math.random() < W.env.noise * 0.01) click(e, 0.04);
    });
  };

  // ================= ذخیره / راه‌اندازی =================
  T.save = function () {
    const pos = {}, gauge = {}; T.eps.forEach((e) => { pos[e.id] = [e.x, e.y]; if (e.kind === 'fixed') gauge[e.id] = e.gauge; });
    const ex = T.ex; BZ.store.set('tel', { pos, gauge, on: { m1: T.by['9101'].on, m2: T.by['9102'].on }, ex: { medium: ex.medium, ec: ex.ec, load: ex.load, svcProg: ex.svcProg, pps: ex.pps, trunkN: ex.trunkN, mains: ex.mains } });
  };
  T.init = function () {
    const sv = BZ.store.get('tel', {}) || {};
    DEF.forEach((d) => {
      const e = Object.assign({ st: 'idle', tone: null, dial: '', dialAt: 0, offhook: false, call: null, tok: 0, stT: nowS(), vol: 0.8, on: true, cell: null, q: 0, entry: '', loop: [], srcs: [], reg: false, pd: new PulseDec(), rot: null, ho: 0 }, d);
      if (sv.pos && sv.pos[d.id]) { e.x = sv.pos[d.id][0]; e.y = sv.pos[d.id][1]; }
      if (sv.gauge && sv.gauge[d.id] && GAUGES[sv.gauge[d.id]]) e.gauge = sv.gauge[d.id];
      if (e.kind === 'mobile' && sv.on && sv.on[d.id] != null) e.on = !!sv.on[d.id];
      refreshLine(e); T.eps.push(e); T.by[e.num] = e;
    });
    Object.keys(PERS).forEach((k) => { T.pers['041' + k] = Object.assign({ num: '041' + k }, PERS[k]); });
    Object.assign(T.ex, sv.ex || {});
    W.cells.forEach((cl) => { const A = cl.apk * T.profile(W.hour()); T.rt.cells[cl.id] = { bg: Math.min(cl.tch, poisson(A)), use: 0, off: 0, blk: 0, N: cl.tch, apk: cl.apk, A }; });
    T.rt.trunk.bg = Math.min(T.ex.trunkN, poisson(1.8 * T.profile(W.hour()))); T.rt.trunk.N = T.ex.trunkN;
    T.eps.forEach((e) => { if (isMobile(e)) reselect(e); });
  };
  T.init();

  // ---------- آزمون‌های خودکار (در تب آزمایشگاه ← آزمون خودکار) ----------
  BZ.extraTests = (BZ.extraTests || []).concat([
    ['مخابرات: ارلانگ B (۱ مدار، ۱ ارلانگ = ۵۰٪؛ ۲ مدار = ۲۰٪)', () => { const a = T.erlangB(1, 1), b = T.erlangB(1, 2); return [Math.abs(a - 0.5) < 1e-9 && Math.abs(b - 0.2) < 1e-9, a.toFixed(3) + ' | ' + b.toFixed(3)]; }],
    ['مخابرات: قانون اهم حلقه (۵ کیلومتر، ۰٫۴mm ≈ ۲۳٫۲ میلی‌آمپر)', () => { const e = { km: 5, gauge: '0.4' }, I = (48 * 1000) / (2 * 5 * 137 + 300 + 400); return [Math.abs(I - 23.19) < 0.05 && I > I_MIN, I.toFixed(2) + ' mA']; }],
    ['مخابرات: تضعیف خط با √f بالا می‌رود (۳kHz / ۱kHz = √۳)', () => { const e = { km: 5, gauge: '0.4' }, r = attAt(e, 3000) / attAt(e, 1000); return [Math.abs(r - Math.sqrt(3)) < 1e-9, r.toFixed(4)]; }],
    ['مخابرات: دیکودر DTMF هر ۱۶ کلید را روی خط بی‌نویز درست می‌خواند', () => { const e = { km: 4, gauge: '0.4', kind: 'fixed' }; let bad = ''; KEYS.forEach((k) => { const r = T.dtmfDecode(e, k, 0.002); if (!r.ok || r.digit !== k) bad += k + '(' + r.reason + ') '; }); return [!bad, bad || '۱۶ از ۱۶']; }],
    ['مخابرات: خط خیلی بلند و باریک DTMF را رد می‌کند (twist/ضعف سیگنال)', () => { const e = { km: 60, gauge: '0.4', kind: 'fixed' }; const r = T.dtmfDecode(e, '5', 0.002); return [!r.ok, r.reason]; }],
    ['مخابرات: شمارندهٔ پالس ۷ پالس ← رقم ۷؛ ۱۰ پالس ← ۰؛ پالس بلند نامعتبر', () => {
      const run = (n, brk) => { const d = new PulseDec(); let t = 1000; for (let i = 0; i < n; i++) { d.feed(true, t); d.feed(false, t + brk); t += 100; } return d.flush().digit; };
      const a = run(7, 60), b = run(10, 60), c = run(3, 200); return [a === 7 && b === 0 && c === -1, a + ',' + b + ',' + c];
    }],
    ['مخابرات: طرح شماره‌گیری (۱۰۰ سرویس، ۲۲۰۱ محلی، ۹۱۰۱ موبایل، ۰۴۱۵۰۱ بین‌شهری، ۷ نامعتبر)', () => { const k = (d) => analyze(d).k; const r = [k('100'), k('2201'), k('9101'), k('041501'), k('7'), k('22'), k('0')]; return [r.join() === 'svc,loc,mob,trk,bad,need,need', r.join()]; }],
    ['مخابرات: برج موبایل: قدرت سیگنال با فاصله کم می‌شود و بیرون برد صفر است', () => { const cl = W.cells[0], at = (d) => BZ.rf.strength(cl, Object.assign({}, W.env, { rx: { x: cl.x + d, y: cl.y } }), false), a = at(1), b = at(6), c = at(40); return [a > b && b > c && c === 0, a.toFixed(2) + ' > ' + b.toFixed(2) + ' > ' + c.toFixed(2)]; }],
    ['مخابرات: الگوی ترافیک شب (۲۰:۰۰) پرتر از ظهر زود (۰۴:۰۰)', () => { const a = T.profile(20), b = T.profile(4); return [a > 0.9 && b < 0.2, a.toFixed(2) + ' / ' + b.toFixed(2)]; }],
  ]);
})();
