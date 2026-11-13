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

/* ---------- Цены ----------
   PRICES — из прайса на сайте («от»).
   CLASS_K — коэффициенты по классу авто. Пока 1: студия не публикует наценку
   по классам. Если она есть, поменяйте числа здесь, калькулятор пересчитает сам. */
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

// Примерка (viz3d.js) → калькулятор: подставляем выбранную плёнку
document.addEventListener('xam-tint-to-calc', e => {
  const d = e.detail || {};
  pickNearest('ff', d.front); pickNearest('fr', d.rear);
  setZone('front', true); setZone('rear', true);
  if (d.windshield < 85) setZone('windshield', true);
  renderCalc();
});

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
  return { cls, zones, ff, fr, fl, lines, sum, pack, onlyQuote: zones.length > 0 && sum === 0 };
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
