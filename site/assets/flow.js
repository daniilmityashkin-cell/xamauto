/* Навигация по страницам-сценам:
   - десктоп: колесо / стрелки внутри 3D-истории переключают главы целиком
     (один «щелчок» = одна глава, докручивать не нужно); на краях истории
     управление отдаётся обычной прокрутке страницы;
   - телефон: кнопки «вперёд / назад» по секциям (внутри истории - по главам),
     плюс мягкая «примагниченность» глав при касании. */
(() => {
'use strict';
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;
const narrow = matchMedia('(max-width: 900px)');
const behavior = reduced ? 'auto' : 'smooth';
const story = document.getElementById('story');
const SECTIONS = ['top', 'story', 'tint', 'services', 'calc', 'prices', 'protection', 'process', 'works', 'reviews', 'faq', 'booking']
  .map(id => document.getElementById(id)).filter(Boolean);
const NAV_OFFSET = 70;

const absTop = el => el.getBoundingClientRect().top + scrollY;

// все «остановки» страницы: секции, а внутри истории - каждая глава
function stops() {
  const out = [];
  SECTIONS.forEach(el => {
    if (!el.getClientRects().length) return;                       // секция скрыта (например, «Примерка» на телефоне)
    if (el === story) {
      const ch = story.querySelector('.chapter'), vh = (ch && ch.offsetHeight) || innerHeight, t = absTop(story), n = story.querySelectorAll('.chapter').length;
      for (let i = 0; i < n; i++) out.push(Math.round(t + i * vh));
    } else out.push(Math.round(el === SECTIONS[0] ? 0 : absTop(el) - NAV_OFFSET));
  });
  return out.sort((a, b) => a - b).filter((v, i, a) => !i || v - a[i - 1] > 6);
}
const goTo = top => scrollTo({ top: Math.max(0, top), behavior });

// ---------- кнопки секций (телефон) ----------
const nav = document.getElementById('secnav');
function stepSection(dir) {
  const list = stops(), y = scrollY;
  const t = dir > 0 ? list.find(v => v > y + 8) : [...list].reverse().find(v => v < y - 8);
  if (t !== undefined) goTo(t);
}
function paintNav() {
  if (!nav) return;
  const list = stops(), y = scrollY, [prev, next] = nav.querySelectorAll('.secnav__btn');
  prev.disabled = !list.some(v => v < y - 8);
  next.disabled = !list.some(v => v > y + 8);
}
if (nav) {
  nav.addEventListener('click', e => { const b = e.target.closest('.secnav__btn'); if (b) stepSection(+b.dataset.dir); });
  addEventListener('scroll', paintNav, { passive: true }); addEventListener('resize', paintNav); paintNav();
}

// ---------- история: одна «порция» прокрутки = одна глава ----------
let lock = 0, lastWheel = 0, pending = null;
// пока идёт перелёт, повторные щелчки игнорируются; замок снимается, когда страница дошла до главы (или через 2 с)
addEventListener('scroll', () => {
  if (pending !== null && Math.abs(scrollY - pending) < 3) { pending = null; lock = performance.now() + 140; }
}, { passive: true });
const fly = top => { pending = Math.max(0, Math.round(top)); lock = performance.now() + (reduced ? 150 : 2000); goTo(top); };
function storyMetrics() {
  const ch = story.querySelector('.chapter'), vh = (ch && ch.offsetHeight) || innerHeight, top = absTop(story), total = story.offsetHeight - vh;
  return { vh, top, total, pos: scrollY - top, last: Math.round(total / vh) };
}
// возвращает true, если событие обработано историей
function stepStory(dir) {
  const { vh, top, total, pos, last } = storyMetrics();
  if (pos < -vh * .45 || pos > total + vh * .45) return false;     // далеко от истории
  const idx = pos / vh, eps = .02;
  let target;
  if (pos < -2) target = dir > 0 ? 0 : null;                        // подходим сверху: притягиваем к первой главе
  else if (pos > total + 2) target = dir < 0 ? last : null;           // уходим вниз: притягиваем к последней
  else if (dir > 0) target = idx >= last - eps ? null : Math.floor(idx + eps) + 1;
  else target = idx <= eps ? null : Math.ceil(idx - eps) - 1;
  if (target === null) return false;                              // край: обычная прокрутка страницы
  fly(top + clamp(target, 0, last) * vh);
  return true;
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

if (story && finePointer) {
  addEventListener('wheel', e => {
    if (e.ctrlKey || e.metaKey || !e.deltaY || narrow.matches) return;
    const now = performance.now(), gap = now - lastWheel; lastWheel = now;
    const { vh, pos, total } = storyMetrics();
    if (pos < -vh * .45 || pos > total + vh * .45) return;
    if (now < lock) { e.preventDefault(); return; }                // идёт перелёт
    if (gap < 70 && now - lock < 1200) { e.preventDefault(); return; } // хвост инерции трекпада
    if (stepStory(Math.sign(e.deltaY))) e.preventDefault();
  }, { passive: false });

  addEventListener('keydown', e => {
    if (e.altKey || e.ctrlKey || e.metaKey || /^(INPUT|TEXTAREA|SELECT|BUTTON|A)$/.test(document.activeElement && document.activeElement.tagName)) return;
    const dir = { ArrowDown: 1, PageDown: 1, ' ': e.shiftKey ? -1 : 1, ArrowUp: -1, PageUp: -1 }[e.key];
    if (!dir || performance.now() < lock) return;
    if (stepStory(dir)) e.preventDefault();
  });
}


// ---------- телефон: свайп внутри истории = одна глава ----------
if (story && !finePointer) {
  let y0 = null, done = false, settle = 0;
  const range = () => { const m = storyMetrics(); return { ...m, inside: m.pos > -m.vh * .35 && m.pos < m.total + m.vh * .35 }; };
  let mode = null;   // режим жеста определяется один раз: 'story' - листаем главы, 'native' - обычная прокрутка
  addEventListener('touchstart', e => { if (e.touches.length === 1) { y0 = e.touches[0].clientY; done = false; mode = null; } }, { passive: true });
  addEventListener('touchmove', e => {
    if (y0 === null || mode === 'native') return;
    const dy = y0 - e.touches[0].clientY, dir = Math.sign(dy);
    if (mode === null) {
      if (Math.abs(dy) < 4) return;
      const m = range();
      const edge = (Math.abs(m.pos) <= 2 && dir < 0) || (Math.abs(m.pos - m.total) <= 2 && dir > 0);
      mode = m.inside && !edge ? 'story' : 'native';
      if (mode === 'native') return;
    }
    e.preventDefault();
    if (!done && Math.abs(dy) > 24 && performance.now() >= lock) { done = true; stepStory(dir); }
  }, { passive: false });
  addEventListener('touchend', () => { y0 = null; }, { passive: true });
  // если страница «доехала» по инерции и остановилась между главами - мягко досаживаем на ближайшую
  addEventListener('scroll', () => {
    clearTimeout(settle);
    settle = setTimeout(() => {
      if (pending !== null || y0 !== null) return;
      const m = range(); if (m.pos <= 2 || m.pos >= m.total - 2 || !m.inside) return;
      const k = Math.round(m.pos / m.vh), off = Math.abs(m.pos - k * m.vh);
      if (off > 3) fly(m.top + k * m.vh);
    }, 160);
  }, { passive: true });
}

// «Пропустить 3D»: на телефоне «Примерки» нет - ведём к следующей видимой секции
const skip = story && story.querySelector('[data-skip]');
if (skip) skip.addEventListener('click', e => {
  const next = SECTIONS.slice(SECTIONS.indexOf(story) + 1).find(el => el.getClientRects().length);
  if (!next) return;
  e.preventDefault(); goTo(absTop(next) - NAV_OFFSET);
});
})();
