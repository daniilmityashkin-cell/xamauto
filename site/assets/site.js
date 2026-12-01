/* ХАМ AUTO - визуализатор тонировки, калькулятор, запись, фирменные движения.
   Весь текст страницы лежит в HTML; этот файл только оживляет его. */
(() => {
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;
const rub = n => n.toLocaleString('ru-RU').replace(/ /g, ' ');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* ---------- Цены (из прайса на сайте, «от») ---------- */
const PRICES = { front: 4000, rear: 5000, lights: 5000, removal: 1000, windshield: null };
const ZONE_NAME = { front: 'Передняя полусфера', rear: 'Задняя полусфера', windshield: 'Лобовое', lights: 'Плёнка на фары', removal: 'Снятие старой плёнки' };
const protectionPrices = window.XamProtectionPrices;
Object.entries(protectionPrices.zones).forEach(([id, z]) => { PRICES['risk_' + id] = z.price; ZONE_NAME['risk_' + id] = z.name; });
const TG_USER = 'Arturr_01';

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
let calcMode = 'tint';
const activePanel = () => $(`[data-calc-panel="${calcMode}"]`, calc);
const handlesCount = () => protectionPrices.handlesCount($('#calc-handles', calc).value);
const zoneInput = z => $(`input[name="zone"][value="${z}"]`, calc);

function setZone(z, on) { const i = zoneInput(z); if (i) i.checked = on; }
// короткая вспышка зоны на схеме при нажатии
function pulseZone(id) {
  if (reduced) return;
  const g = $(`.topview .zone[data-zone="${id}"]`, calc);
  if (!g) return;
  g.classList.remove('is-pulse'); void g.getBoundingClientRect(); g.classList.add('is-pulse');
}

// Примерка (viz3d.js) → калькулятор: переносим отмеченные зоны
document.addEventListener('xam-tint-to-calc', e => {
  const d = e.detail || {};
  const tintMode = $('input[name="calc-mode"][value="tint"]', calc);
  tintMode.checked = true; tintMode.dispatchEvent(new Event('change', { bubbles: true }));
  setZone('front', d.front < 90); setZone('rear', d.rear < 90); setZone('windshield', d.windshield < 90);
  if (!$$('input[name="zone"]:checked', activePanel()).length) { setZone('front', true); setZone('rear', true); }
  renderCalc();
});

// При выборе всех зон защиты автоматически действует акционная цена комплекта.
function calcState() {
  const zones = $$('input[name="zone"]:checked', activePanel()).map(i => i.value);
  const lines = []; let sum = 0, quote = false;
  zones.forEach(z => {
    const count = z === 'risk_handles' ? handlesCount() : 1;
    const p = PRICES[z] === null ? null : PRICES[z] * count;
    if (p) sum += p; else quote = true;
    lines.push({ zone: z, name: ZONE_NAME[z] + (z === 'risk_handles' ? ` · ${count} шт.` : ''), price: p ? 'от ' + rub(p) + ' ₽' : 'по запросу' });
  });
  const promotion = calcMode === 'protection' &&
    Object.keys(protectionPrices.zones).every(id => zones.includes('risk_' + id));
  if (promotion) {
    const discount = sum - protectionPrices.promotion.price;
    lines.push({ zone: 'promotion', name: 'Скидка по акции', price: '− ' + rub(discount) + ' ₽' });
    sum = protectionPrices.promotion.price;
  }
  const full = zones.includes('front') && zones.includes('rear');
  let pack = '';
  if (!zones.length) pack = 'ВЫБЕРИ ЗОНЫ НА СХЕМЕ';
  else if (promotion) pack = 'АКЦИЯ · ВСЕ ЗОНЫ РИСКА';
  else if (calcMode === 'protection') pack = 'ЗАЩИТА ЗОН РИСКА';
  else if (full) pack = 'ПОЛНЫЙ КРУГ' + (zones.length > 2 ? ' + ДОП. ЗОНЫ' : '');
  else pack = zones.map(z => ZONE_NAME[z].toUpperCase()).join(' + ');
  return { zones, lines, sum, quote, pack, promotion, mode: calcMode };
}

function calcMessage(s) {
  const out = ['Здравствуйте! Расчёт с сайта: ' + (s.mode === 'protection' ? 'защита зон риска' : 'тонировка')];
  s.lines.forEach(l => out.push(`- ${l.name}: ${l.price}`));
  if (s.sum) out.push(s.promotion
    ? `Итого по акции «Все зоны риска»: ${rub(s.sum)} ₽`
    : `Итого: от ${rub(s.sum)} ₽${s.quote ? ' (+ лобовое по запросу)' : ''}`);
  out.push(s.promotion
    ? 'Хочу записаться на акцию. Когда есть время?'
    : 'Класс авто и доплату обсудим лично. Хочу записаться, когда есть время?');
  return out.join('\n');
}

function renderCalc() {
  const s = calcState();
  $('#calc-promotion').hidden = calcMode !== 'protection';
  const selectAll = $('#calc-select-all');
  selectAll.checked = s.promotion && handlesCount() === 4;
  selectAll.indeterminate = calcMode === 'protection' && !selectAll.checked && s.zones.length > 0;
  $$('.topview [data-zone]', calc).forEach(g => g.classList.toggle('is-on', s.zones.includes(g.dataset.zone)));
  $('#calc-pack').textContent = s.pack;
  $('#calc-note').textContent = s.promotion
    ? 'Акция «Все зоны риска»: все 10 зон за 40 000 ₽. Акционная цена уже применена к расчёту.'
    : calcMode === 'protection'
    ? 'Расчёт по отдельным зонам. Под ручками — от 1 000 ₽ за штуку. Выбери все 10 зон — автоматически применим акцию: 40 000 ₽ за комплект.'
    : 'Доплату за класс автомобиля мастер обсудит лично: в чате или по звонку. Обычная и атермальная плёнка стоят одинаково.';
  $('#calc-sum').textContent = s.sum ? rub(s.sum) : (s.quote ? 'по запросу' : '0');
  $('.total__from', calc).hidden = s.promotion;
  $('.total__sum', calc).classList.toggle('is-text', !s.sum && s.quote);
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
  const z = el.closest('.zone, .tag, .risk-pin, li[data-zone]');
  if (z) return z.dataset.zone;
  const r = el.closest('.zrow');
  return r ? $('input', r).value : null;
};

if (calc) {
  calc.addEventListener('change', e => {
    if (e.target.id === 'calc-select-all') {
      $$('input[name="zone"]', $('[data-calc-panel="protection"]', calc)).forEach(input => { input.checked = e.target.checked; });
      if (e.target.checked) $('#calc-handles', calc).value = '4';
    }
    if (e.target.name === 'calc-mode') {
      calcMode = e.target.value;
      $$('[data-calc-panel]', calc).forEach(panel => { panel.hidden = panel.dataset.calcPanel !== calcMode; });
      calcHighlight(null);
    }
    renderCalc(); if (e.target.name === 'zone') pulseZone(e.target.value); });
  calc.addEventListener('pointerover', e => calcHighlight(zoneOf(e.target)));
  calc.addEventListener('pointerleave', () => calcHighlight(null));
  calc.addEventListener('focusin', e => calcHighlight(zoneOf(e.target)));
  calc.addEventListener('submit', e => e.preventDefault());
  $$('.topview [data-zone]', calc).forEach(g => g.addEventListener('click', () => {
    const i = zoneInput(g.dataset.zone); i.checked = !i.checked; renderCalc(); pulseZone(g.dataset.zone);
  }));
  $('#calc-copy').addEventListener('click', async e => {
    const button = e.currentTarget;
    try { await navigator.clipboard.writeText(calc.dataset.message); flash(button, 'Скопировано'); }
    catch (_) { flash(button, 'Не удалось'); }
  });
  $('#calc-book').addEventListener('click', () => {
    const z = calcState().zones;
    selectService(calcMode === 'protection' ? 'Защита зон риска' : z.length && z.every(x => x === 'lights') ? 'Фары' : 'Тонировка');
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
    const consent = $('#booking-consent', form);
    if (!consent.checked) {
      consent.setAttribute('aria-invalid', 'true');
      showError('Чтобы отправить заявку, подтвердите согласие на обработку персональных данных.');
      consent.focus(); return;
    }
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

  // блик: на тач-устройствах - при появлении карточки на экране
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

/* ================= COOKIE ================= */
(() => {
  const box = document.getElementById('cookie'); if (!box) return;
  let ok = false; try { ok = localStorage.getItem('xam-cookie-ok') === '1'; } catch (_) {}
  if (ok) return;
  box.hidden = false;
  document.getElementById('cookie-ok').addEventListener('click', () => {
    try { localStorage.setItem('xam-cookie-ok', '1'); } catch (_) {}
    box.hidden = true;
  });
})();

/* «Примерка»: на телефонах и планшетах блока нет совсем - удаляем его из страницы.
   На компьютере подключаем 3D-сцену примерки. */
if (matchMedia('(max-width: 999px), (hover: none) and (pointer: coarse)').matches) {
  // на телефоне нет «Примерки», 3D-истории в начале и кнопок ↑↓ - только «Защита зон риска» в 3D
  document.querySelectorAll('#tint, #story, #secnav, .hide-phone').forEach(el => el.remove());
  // без «Примерки» перенумеровываем секции подряд: [ 01 / УСЛУГИ ], [ 02 / РАСЧЁТ ] ...
  let n = 0;
  document.querySelectorAll('main > section.sec .eyebrow').forEach(el => {
    const m = el.textContent.match(/^\[\s*\d+\s*\/\s*(.+?)\s*\]$/);
    if (m) el.textContent = `[ ${String(++n).padStart(2, '0')} / ${m[1]} ]`;
  });
} else {
  for (const src of ['/assets/story.js?v=ca5bea26', '/assets/viz3d.js?v=d7e8f35e']) {
    const sc = document.createElement('script'); sc.type = 'module'; sc.src = src; document.head.appendChild(sc);
  }
}

/* Медиа (фото, 3D-сцены) нельзя сохранить правым кликом, перетаскиванием или долгим нажатием.
   Это сдерживающая мера: скриншот и инструменты разработчика браузер не блокирует. */
(() => {
  const media = el => el && el.closest && el.closest('img, canvas, picture, figure, .card, .work, .topview');
  document.addEventListener('contextmenu', e => { if (media(e.target)) e.preventDefault(); });
  document.addEventListener('dragstart', e => { if (media(e.target)) e.preventDefault(); });
  document.querySelectorAll('img').forEach(i => { i.draggable = false; });
})();
