/* ХАМ AUTO — визуализатор тонировки, калькулятор, запись, фирменные движения.
   Весь текст страницы лежит в HTML; этот файл только оживляет его. */
(() => {
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;
const rub = n => n.toLocaleString('ru-RU').replace(/ /g, ' ');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* ---------- Норма и цены ----------
   LEGAL_MIN — ТР ТС 018/2011: лобовое и передние боковые не меньше 70%.
   PRICES — из прайса на сайте («от»).
   CLASS_K — коэффициенты по классу авто. Пока 1: студия не публикует наценку
   по классам. Если она есть, поменяйте числа здесь, калькулятор пересчитает сам. */
const LEGAL_MIN = 70;
const PRICES = { front: 4000, rear: 5000, lights: 5000, removal: 1000, windshield: null };
const CLASS_K = { small: 1, cross: 1, suv: 1 };
const CLASS_NAME = { small: 'Седан / хэтчбек', cross: 'Кроссовер / универсал', suv: 'Внедорожник / минивэн' };
const ZONE_NAME = { front: 'Передние боковые', rear: 'Задняя полусфера', windshield: 'Лобовое', lights: 'Плёнка на фары', removal: 'Снятие старой плёнки' };
const TG_USER = 'xamautoufa';

/* ================= NAV ================= */
const nav = $('#nav');
const burger = $('.nav__burger');
const menu = $('#menu');
const setMenu = open => { burger.setAttribute('aria-expanded', String(open)); menu.hidden = !open; nav.classList.toggle('is-solid', open || scrollY > 40); };
burger.addEventListener('click', () => setMenu(menu.hidden));
menu.addEventListener('click', e => { if (e.target.closest('a')) setMenu(false); });
addEventListener('keydown', e => { if (e.key === 'Escape' && !menu.hidden) { setMenu(false); burger.focus(); } });
const onScroll = () => nav.classList.toggle('is-solid', scrollY > 40 || !menu.hidden);
addEventListener('scroll', onScroll, { passive: true });
onScroll();

/* ================= ВИЗУАЛИЗАТОР =================
   Настоящее фото из бокса. Стёкла заданы полигонами в пикселях исходного снимка.
   Плёнка гасит свет, прошедший сквозь стекло (салон), но не блики на поверхности —
   поэтому яркие отражения ламп остаются, как в жизни.
   Новый снимок: поменяйте src/crop/zones. Лучше всего — машина без плёнки, в профиль. */
const SCENE = {
  src: '/assets/img/viz-911.webp',
  crop: [0, 0, 1280, 640],           // x, y, w, h в пикселях исходника
  base: 80,                          // примерное светопропускание стёкол на исходном фото, %
  zones: {
    front: [[603,158],[790,160],[797,161],[774,240],[546,240]],
    rear: [[851,161],[870,166],[900,175],[930,187],[960,200],[985,214],[992,224],[980,227],[930,233],[880,237],[835,240],[836,232],[844,180],[849,163]]
  }
};

const viz = $('#viz');
const vz = viz && {
  rear: $('#vz-rear'), front: $('#vz-front'),
  rearOut: $('#vz-rear-out'), frontOut: $('#vz-front-out'),
  rearSpec: $('#vz-rear-spec'), frontSpec: $('#vz-front-spec'),
  pinRear: $('#pin-rear'), pinFr: $('#pin-fr'),
  verdict: $('#viz-verdict'), canvas: $('#viz-canvas'),
  glass: 90, lastBad: null, img: null, raf: 0
};
const filmType = f => f >= 70 ? 'АТЕРМАЛЬНАЯ' : f <= 5 ? '«ГЛУХАЯ»' : 'ТОНИРОВОЧНАЯ';
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function setupCanvas() {
  const [cx, cy, w, h] = SCENE.crop;
  const ctx = vz.canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(vz.img, cx, cy, w, h, 0, 0, w, h);
  vz.ctx = ctx;
  vz.orig = ctx.getImageData(0, 0, w, h);
  vz.out = ctx.createImageData(w, h);
  // маски зон с мягким краем
  vz.masks = {};
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (const [id, poly] of Object.entries(SCENE.zones)) {
    const m = document.createElement('canvas'); m.width = w; m.height = h;
    const mc = m.getContext('2d', { willReadFrequently: true });
    mc.filter = 'blur(1.2px)';
    mc.beginPath();
    poly.forEach(([x, y], i) => { x -= cx; y -= cy; i ? mc.lineTo(x, y) : mc.moveTo(x, y); x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); });
    mc.closePath(); mc.fill();
    const a = mc.getImageData(0, 0, w, h).data, arr = new Float32Array(w * h);
    for (let i = 0; i < arr.length; i++) arr[i] = a[i * 4 + 3] / 255;
    vz.masks[id] = arr;
  }
  buildOverlay();
  vz.box = [Math.max(0, Math.floor(x0) - 3), Math.max(0, Math.floor(y0) - 3), Math.min(w, Math.ceil(x1) + 3), Math.min(h, Math.ceil(y1) + 3)];
  vz.out.data.set(vz.orig.data);
}

// Контур стекла поверх фото — подсвечивается, когда о нём «идёт речь».
function buildOverlay() {
  const [cx, cy, w, h] = SCENE.crop, NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`); svg.setAttribute('class', 'viz__hl'); svg.setAttribute('aria-hidden', 'true');
  for (const [id, poly] of Object.entries(SCENE.zones)) {
    const p = document.createElementNS(NS, 'polygon');
    p.setAttribute('points', poly.map(([x, y]) => `${x - cx},${y - cy}`).join(' '));
    p.dataset.zone = id; svg.appendChild(p);
  }
  vz.canvas.after(svg);
  vz.hl = svg;
}
function vizHighlight(id) {
  if (!vz || !vz.hl) return;
  $$('polygon', vz.hl).forEach(p => p.classList.toggle('is-hl', p.dataset.zone === id));
  $$('.pin', viz).forEach(p => p.classList.toggle('is-hl', p.dataset.zone === id));
  $$('.ctrl[data-zone]', viz).forEach(c => c.classList.toggle('is-hl', c.dataset.zone === id));
}

function paint(tRear, tFr) {
  if (!vz.orig) return;
  const w = vz.orig.width, src = vz.orig.data, dst = vz.out.data, mw = vz.masks.rear, mf = vz.masks.front;
  // доля света сквозь стекло относительно исходного фото
  const k = t => Math.pow(clamp(t / SCENE.base, 0, 1), .9);
  const kw = k(tRear), kf = k(tFr);
  const [bx0, by0, bx1, by1] = vz.box;
  for (let y = by0; y < by1; y++) for (let x = bx0; x < bx1; x++) {
    const i = y * w + x, a = mw[i], b = mf[i];
    if (a + b === 0) continue;
    const p = i * 4, r = src[p], g = src[p + 1], bl = src[p + 2];
    const L = (0.2126 * r + 0.7152 * g + 0.0722 * bl) / 255;
    const keep = smooth(.9, .99, L) * .6;                    // только яркий блик остаётся
    const tr = a >= b ? kw : kf, m = Math.max(a, b);
    const f = 1 - m * (1 - (keep + (1 - keep) * tr));
    // плёнка угольная: чуть холодит и сводит цвет к нейтрали
    const n = m * (1 - tr) * .35, gray = (r + g + bl) / 3;
    dst[p] = (r + (gray - r) * n) * f; dst[p + 1] = (g + (gray - g) * n) * f; dst[p + 2] = (bl + (gray - bl) * n) * f * 1.04;
  }
  vz.ctx.putImageData(vz.out, 0, 0, bx0, by0, bx1 - bx0, by1 - by0);
}

function renderViz(fromUser) {
  const fr = +vz.rear.value, ff = +vz.front.value, g = vz.glass / 100;
  const tr = Math.round(fr * g), tf = Math.round(ff * g);
  vz.rearOut.textContent = fr + '%';
  vz.frontOut.textContent = ff + '%';
  vz.rear.setAttribute('aria-valuetext', `плёнка ${fr}%, итог около ${tr}%`);
  vz.front.setAttribute('aria-valuetext', `плёнка ${ff}%, итог около ${tf}%`);
  vz.rearSpec.textContent = `VLT ${fr}% · ${filmType(fr)} · ИТОГ ≈ ${tr}% · ОГРАНИЧЕНИЙ НЕТ*`;
  vz.frontSpec.textContent = `VLT ${ff}% · ${filmType(ff)} · ИТОГ ≈ ${tf}%`;
  vz.pinRear.textContent = `ЗАДНИЕ ≈ ${tr}%`;
  vz.pinFr.textContent = `ПЕРЕДНИЕ ≈ ${tf}%`;
  vz.pinFr.parentElement.classList.toggle('is-bad', tf < LEGAL_MIN);
  cancelAnimationFrame(vz.raf);
  vz.raf = requestAnimationFrame(() => paint(tr, tf));

  const bad = tf < LEGAL_MIN;
  vz.verdict.classList.toggle('is-bad', bad);
  $('.verdict__title', vz.verdict).textContent = bad
    ? `Не по ГОСТу: передние ≈ ${tf}% при норме ${LEGAL_MIN}%`
    : `Передние: итог ≈ ${tf}% — в пределах нормы`;
  $('.verdict__text', vz.verdict).textContent = bad
    ? 'За такие передние стёкла — штраф по ч. 3.1 ст. 12.5 КоАП и требование снять плёнку. Хочешь темнее — затонируем заднюю полусферу, там ограничений нет.'
    : 'Оценка без замера. Точное значение покажет только прибор, его в студии нет.';
  if (fromUser && vz.lastBad !== null && vz.lastBad !== bad && !reduced) {
    vz.verdict.classList.remove('pop'); void vz.verdict.offsetWidth; vz.verdict.classList.add('pop');
  }
  vz.lastBad = bad;
}

function setGlass(v) {
  vz.glass = v;
  $$('[data-glass]', viz).forEach(b => b.setAttribute('aria-checked', String(+b.dataset.glass === v)));
  renderViz(true);
}

if (viz) {
  // Состояние из ссылки «Поделиться»: ?front=35&rear=5&glass=85#tint
  const q = new URLSearchParams(location.search);
  const qp = (k, lo, hi) => { const n = parseInt(q.get(k), 10); return Number.isFinite(n) ? clamp(n, lo, hi) : null; };
  if (qp('rear', 5, 90) !== null) vz.rear.value = qp('rear', 5, 90);
  if (qp('front', 5, 90) !== null) vz.front.value = qp('front', 5, 90);
  if ([80, 85, 90].includes(qp('glass', 80, 90))) vz.glass = qp('glass', 80, 90);
  $$('[data-glass]', viz).forEach(b => b.setAttribute('aria-checked', String(+b.dataset.glass === vz.glass)));

  vz.rear.addEventListener('input', () => { renderViz(true); vizHighlight('rear'); });
  vz.front.addEventListener('input', () => { renderViz(true); vizHighlight('front'); });
  // наведение / фокус на элемент с data-zone подсвечивает стекло на фото
  viz.addEventListener('pointerover', e => { const z = e.target.closest('[data-zone]'); vizHighlight(z ? z.dataset.zone : null); });
  viz.addEventListener('pointerleave', () => vizHighlight(null));
  viz.addEventListener('focusin', e => { const z = e.target.closest('[data-zone]'); vizHighlight(z ? z.dataset.zone : null); });
  viz.addEventListener('focusout', () => vizHighlight(null));
  $$('[data-glass]', viz).forEach(b => b.addEventListener('click', () => setGlass(+b.dataset.glass)));
  $('.seg', viz).addEventListener('keydown', e => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const opts = [90, 85, 80], i = opts.indexOf(vz.glass);
    const n = opts[clamp(i + (e.key === 'ArrowRight' ? 1 : -1), 0, 2)];
    setGlass(n); $(`[data-glass="${n}"]`, viz).focus(); e.preventDefault();
  });

  // фото грузим, когда блок близко к экрану
  const load = () => {
    if (vz.img) return;
    vz.img = new Image();
    vz.img.decoding = 'async';
    vz.img.onload = () => { setupCanvas(); renderViz(); };
    vz.img.src = SCENE.src;
  };
  if ('IntersectionObserver' in window) {
    const lio = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { load(); lio.disconnect(); } }, { rootMargin: '600px' });
    lio.observe(viz);
  } else load();

  $('#viz-share').addEventListener('click', async e => {
    const url = `${location.origin}${location.pathname}?front=${vz.front.value}&rear=${vz.rear.value}&glass=${vz.glass}#tint`;
    const text = `Примерил тонировку: передние ${vz.front.value}%, задние ${vz.rear.value}%. Проверь, что по ГОСТу:`;
    try {
      if (navigator.share) { await navigator.share({ title: 'Примерка тонировки — ХАМ AUTO', text, url }); return; }
      await navigator.clipboard.writeText(url);
      flash(e.currentTarget, 'Ссылка скопирована');
    } catch (_) { /* окно закрыли — ничего не делаем */ }
  });

  $('#viz-to-calc').addEventListener('click', () => {
    pickNearest('ff', +vz.front.value);
    pickNearest('fr', +vz.rear.value);
    setZone('front', true); setZone('rear', true);
    renderCalc();
  });

  renderViz();
}

function flash(btn, msg) {
  const old = btn.textContent; btn.textContent = msg; btn.disabled = true;
  setTimeout(() => { btn.textContent = old; btn.disabled = false; }, 1800);
}

/* ================= КАЛЬКУЛЯТОР ================= */
const calc = $('#calc-form');
const zoneInput = z => $(`input[name="zone"][value="${z}"]`, calc);
const val = name => $(`input[name="${name}"]:checked`, calc)?.value;

function setZone(z, on) { const i = zoneInput(z); if (i) i.checked = on; }
function pickNearest(name, target) {
  const inputs = $$(`input[name="${name}"]`, calc);
  let best = inputs[0];
  inputs.forEach(i => { if (Math.abs(+i.value - target) < Math.abs(+best.value - target)) best = i; });
  best.checked = true;
}

// короткая вспышка зоны на схеме при нажатии
function pulseZone(id) {
  if (reduced) return;
  const g = $(`.topview .zone[data-zone="${id}"]`, calc);
  if (!g) return;
  g.classList.remove('is-pulse'); void g.getBoundingClientRect(); g.classList.add('is-pulse');
}

function calcState() {
  const cls = val('cls'), k = CLASS_K[cls] || 1;
  const zones = $$('input[name="zone"]:checked', calc).map(i => i.value);
  const ff = +val('ff'), fr = +val('fr'), fl = val('fl');
  const lines = [];
  let sum = 0;
  zones.forEach(z => {
    const p = PRICES[z];
    let film = '';
    if (z === 'front') film = ` · плёнка ${ff}%${ff >= 70 ? ' атермальная' : ''}`;
    if (z === 'rear') film = ` · плёнка ${fr}%${fr >= 70 ? ' атермальная' : ''}`;
    if (z === 'lights') film = fl === 'tint' ? ' · тонированная' : ' · прозрачная';
    if (p) sum += Math.round(p * k / 100) * 100;
    lines.push({ zone: z, name: ZONE_NAME[z] + film, price: p ? 'от ' + rub(Math.round(p * k / 100) * 100) + ' ₽' : 'по запросу' });
  });
  const tint = zones.includes('front') && zones.includes('rear');
  let pack = '';
  if (!zones.length) pack = 'ВЫБЕРИ ЗОНЫ НА СХЕМЕ';
  else if (tint) pack = 'ПОЛНЫЙ КРУГ' + (zones.length > 2 ? ' + ДОП. ЗОНЫ' : '');
  else pack = zones.map(z => ZONE_NAME[z].toUpperCase()).join(' + ');
  const illegalFront = zones.includes('front') && Math.round(ff * .9) < LEGAL_MIN;
  return { cls, zones, ff, fr, fl, lines, sum, pack, illegalFront, onlyQuote: zones.length > 0 && sum === 0 };
}

function calcMessage(s) {
  const out = ['Здравствуйте! Расчёт с сайта:', 'Авто: ' + CLASS_NAME[s.cls]];
  s.lines.forEach(l => out.push(`— ${l.name} — ${l.price}`));
  if (s.sum) out.push(`Итого: от ${rub(s.sum)} ₽`);
  out.push('Хочу записаться. Когда есть время?');
  return out.join('\n');
}

function renderCalc() {
  const s = calcState();
  $$('.topview [data-zone]', calc).forEach(g => {
    const on = s.zones.includes(g.dataset.zone);
    g.classList.toggle('is-on', on);
    g.classList.toggle('is-dark', on && ((g.dataset.zone === 'front' && s.ff <= 15) || (g.dataset.zone === 'rear' && s.fr <= 15)));
  });
  $('#film-front').hidden = !s.zones.includes('front');
  $('#film-rear').hidden = !s.zones.includes('rear');
  $('#film-lights').hidden = !s.zones.includes('lights');
  $('#calc-pack').textContent = s.pack;
  $('#calc-sum').textContent = s.sum ? rub(s.sum) : (s.onlyQuote ? '—' : '0');
  $('#calc-lines').replaceChildren(...s.lines.map(l => {
    const li = document.createElement('li'); li.dataset.zone = l.zone;
    const a = document.createElement('span'); a.textContent = l.name;
    const b = document.createElement('span'); b.textContent = l.price;
    li.append(a, b); return li;
  }));
  const warn = $('#calc-warn');
  warn.hidden = !s.illegalFront;
  if (s.illegalFront) warn.textContent = `Передние с плёнкой ${s.ff}% дадут итог ≈ ${Math.round(s.ff * .9)}% — ниже 70%. Это не по ГОСТу: штраф по ч. 3.1 ст. 12.5 КоАП.`;
  const msg = calcMessage(s);
  $('#calc-tg').href = `https://t.me/${TG_USER}?text=${encodeURIComponent(msg)}`;
  calc.dataset.message = msg;
}

// Подсветка зоны: схема ↔ список ↔ строки итога
function calcHighlight(id) {
  $$('.topview [data-zone]', calc).forEach(g => g.classList.toggle('is-hl', g.dataset.zone === id));
  $$('.zrow', calc).forEach(r => r.classList.toggle('is-hl', $('input', r).value === id));
  $$('#calc-lines li', calc).forEach(li => li.classList.toggle('is-hl', li.dataset.zone === id));
}
const zoneOf = el => {
  const z = el.closest('.zone, .tag, li[data-zone]');
  if (z) return z.dataset.zone;
  const r = el.closest('.zrow');
  return r ? $('input', r).value : null;
};

if (calc) {
  calc.addEventListener('change', e => { renderCalc(); if (e.target.name === 'zone') pulseZone(e.target.value); });
  calc.addEventListener('pointerover', e => calcHighlight(zoneOf(e.target)));
  calc.addEventListener('pointerleave', () => calcHighlight(null));
  calc.addEventListener('focusin', e => calcHighlight(zoneOf(e.target)));
  calc.addEventListener('submit', e => e.preventDefault());
  $$('.topview [data-zone]', calc).forEach(g => g.addEventListener('click', () => {
    const i = zoneInput(g.dataset.zone); i.checked = !i.checked; renderCalc(); pulseZone(g.dataset.zone);
  }));
  $('#calc-copy').addEventListener('click', async e => {
    try { await navigator.clipboard.writeText(calc.dataset.message); flash(e.currentTarget, 'Скопировано'); }
    catch (_) { flash(e.currentTarget, 'Не удалось'); }
  });
  $('#calc-book').addEventListener('click', () => {
    const z = calcState().zones;
    selectService(z.length && z.every(x => x === 'lights') ? 'Фары' : 'Тонировка');
  });
  renderCalc();
}

/* ================= ЗАПИСЬ ================= */
const form = $('#booking-form');
function selectService(name) {
  const r = form && $(`input[name="service"][value="${name}"]`, form);
  if (r) r.checked = true;
}
$$('[data-service]').forEach(a => a.addEventListener('click', () => selectService(a.dataset.service)));
document.addEventListener('xam-protection-booking', () => selectService('Защита зон риска'));

if (form) {
  const err = $('#booking-error');
  const btn = $('button[type="submit"]', form);
  const btnLabel = btn.innerHTML;
  let sending = false;
  const showError = (msg, field) => {
    err.textContent = msg; err.hidden = false;
    $$('[data-booking-field]', form).forEach(i => {
      const bad = i.dataset.bookingField === field;
      i.setAttribute('aria-invalid', String(bad));
      if (bad) i.setAttribute('aria-describedby', 'booking-error'); else i.removeAttribute('aria-describedby');
    });
    if (field) $(`[data-booking-field="${field}"]`, form)?.focus();
  };
  form.addEventListener('input', () => { err.hidden = true; $$('[aria-invalid]', form).forEach(i => i.removeAttribute('aria-invalid')); });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (sending) return;
    if (!window.XamBooking) { showError('Форма временно недоступна. Позвоните нам.'); return; }
    const data = {
      name: form.elements.name.value, phone: form.elements.phone.value, car: form.elements.car.value,
      service: $('input[name="service"]:checked', form)?.value
    };
    const checked = window.XamBooking.validate(data);
    if (!checked.ok) { showError(checked.message, checked.field); return; }
    sending = true; btn.disabled = true; btn.setAttribute('aria-busy', 'true'); btn.textContent = 'Отправляем…';
    try {
      await window.XamBooking.send(checked.values);
      form.hidden = true;
      const done = $('#booking-done'); done.hidden = false; done.focus();
    } catch (error) {
      showError(window.XamBooking.message(error));
    } finally {
      sending = false; btn.disabled = false; btn.removeAttribute('aria-busy'); btn.innerHTML = btnLabel;
    }
  });
}

/* ================= ДВИЖЕНИЕ =================
   Четыре фирменных жеста: шторка-плёнка, маска заголовков, блик, магнитные кнопки.
   При prefers-reduced-motion ничего из этого не включается. */
if (!reduced && 'IntersectionObserver' in window) {
  document.documentElement.classList.add('motion');
  const io = new IntersectionObserver(entries => entries.forEach(en => {
    if (!en.isIntersecting) return;
    en.target.classList.add('is-in');
    io.unobserve(en.target);
  }), { rootMargin: '0px 0px -8% 0px', threshold: 0 });
  $$('[data-wipe], .reveal-lines').forEach(el => io.observe(el));

  // счётчики в hero
  const counters = $$('[data-count]');
  const runCounters = () => {
    const t0 = performance.now(), dur = 1300;
    const tick = now => {
      const p = clamp((now - t0) / dur, 0, 1), e = 1 - Math.pow(1 - p, 3);
      counters.forEach(c => {
        const to = +c.dataset.count, d = +(c.dataset.decimals || 0);
        c.textContent = (to * e).toFixed(d).replace('.', ',');
      });
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  if (counters.length) runCounters();

  // блик: на тач-устройствах — при появлении карточки на экране
  if (!finePointer) {
    const gio = new IntersectionObserver(entries => entries.forEach(en => {
      if (!en.isIntersecting) return;
      setTimeout(() => en.target.classList.add('is-shine'), 250);
      gio.unobserve(en.target);
    }), { threshold: .6 });
    $$('.glare').forEach(el => gio.observe(el));
  }

  // магнитные кнопки (только мышь)
  if (finePointer) {
    $$('[data-magnetic]').forEach(b => {
      b.style.transition = 'transform .35s cubic-bezier(.2,.7,.1,1), background .2s';
      b.addEventListener('pointermove', e => {
        const r = b.getBoundingClientRect();
        const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
        b.style.transform = `translate(${dx * .18}px, ${dy * .3}px)`;
      });
      b.addEventListener('pointerleave', () => { b.style.transform = ''; });
    });
  }
}
})();
