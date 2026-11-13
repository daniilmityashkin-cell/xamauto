/* Примерка тонировки на 3D-модели: три ползунка, сравнение «до / после»,
   ракурсы, готовые варианты. Состояние плёнки хранится в сцене и не сбрасывается
   при смене ракурса. Подсветка стекла совпадает с его геометрией. */
import { CarStage, THREE, CameraRig, clamp } from './car-scene.js';

const root = document.getElementById('viz');
if (!root) throw new Error('no viz');
const $ = (s, r = root) => r.querySelector(s);
const $$ = (s, r = root) => [...r.querySelectorAll(s)];
const canvas = $('.viz__canvas'), stageEl = $('.viz__stage');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const mobile = matchMedia('(max-width: 760px), (pointer: coarse)').matches;

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const VIEWS = {
  three: { pos: V(4.7, 1.45, 5.5), look: V(0, .72, .1) },
  side:  { pos: V(7.6, 1.05, .15), look: V(0, .78, .1) },
  front: { pos: V(2.3, 1.5, 6.6), look: V(0, .8, .6) },
  rear:  { pos: V(-2.6, 1.55, -6.4), look: V(0, .8, -.5) },
  top:   { pos: V(.6, 10.8, 3.0), look: V(0, .3, .05) }
};
const ZONES = ['windshield', 'front', 'rear'];
const LABEL = { windshield: 'ЛОБОВОЕ', front: 'ПЕРЕДНЯЯ', rear: 'ЗАДНИЕ' };
const PRESETS = { light: { windshield: 85, front: 80, rear: 80 }, classic: { windshield: 90, front: 35, rear: 35 }, dark: { windshield: 90, front: 15, rear: 5 } };

const inputs = Object.fromEntries(ZONES.map(z => [z, $('#vz-' + z)]));
const outs = Object.fromEntries(ZONES.map(z => [z, $('#vz-' + z + '-out')]));
const specs = Object.fromEntries(ZONES.map(z => [z, $('#vz-' + z + '-spec')]));
const verdict = $('#viz-verdict');
const cmpBox = $('.cmp'), cmpRange = $('.cmp__range'), cmpLine = $('.cmp__line'), cmpBtn = $('#viz-compare');

// ---- состояние из ссылки: ?ws=90&front=35&rear=5 ----
const q = new URLSearchParams(location.search);
const qv = (k, z) => { const n = parseInt(q.get(k), 10); if (Number.isFinite(n)) inputs[z].value = clamp(n, 5, 90); };
qv('ws', 'windshield'); qv('front', 'front'); qv('rear', 'rear');

const kind = v => v >= 70 ? 'АТЕРМАЛЬНАЯ' : v <= 8 ? '«ГЛУХАЯ»' : 'ТОНИРОВОЧНАЯ';
const describe = v => v >= 70 ? 'светлая атермальная: почти прозрачная, но заметно режет жару'
  : v >= 40 ? 'лёгкое затемнение: салон читается силуэтом'
  : v >= 15 ? 'тёмная: днём салон скрыт, ночью обзор заметно ниже'
  : '«глухая»: снаружи салон не виден даже днём';
const values = () => Object.fromEntries(ZONES.map(z => [z, +inputs[z].value]));

const pins = [];
function paintUI() {
  const v = values();
  ZONES.forEach(z => {
    outs[z].textContent = v[z] + '%';
    inputs[z].setAttribute('aria-valuetext', `плёнка ${v[z]}%`);
    specs[z].textContent = `VLT ${v[z]}% · ${kind(v[z])}`;
  });
  $('.verdict__title', verdict).textContent = `Задние ${v.rear}% - ${describe(v.rear)}`;
  $$('[data-preset]').forEach(b => { const p = PRESETS[b.dataset.preset]; b.setAttribute('aria-pressed', String(ZONES.every(z => p[z] === v[z]))); });
  pins.forEach(p => { p.label.textContent = `${LABEL[p.zone]} ${v[p.zone]}%`; });
}

// ---- сцена ----
const stage = new CarStage(canvas, { mobile, reduced, fov: 28 });
const rig = new CameraRig(stage.camera);
let ready = false, visible = false, raf = 0, last = 0, view = 'three';
// на узком кадре отодвигаем камеру, чтобы машина целиком помещалась
const framed = name => {
  const v = VIEWS[name], k = clamp(1.55 / Math.max(.5, stage.W / stage.H || 1.6), 1, 2.1) * (stage.W >= 1000 ? 1.32 : 1);
  return { look: v.look, pos: v.look.clone().add(v.pos.clone().sub(v.look).multiplyScalar(k)) };
};

ZONES.forEach(zone => {
  const el = document.createElement('div'); el.className = 'vpin mono is-hidden'; el.dataset.zone = zone;
  el.innerHTML = '<i></i><span></span>'; $('.viz__pins').appendChild(el);
  pins.push({ zone, el, label: el.querySelector('span'), info: null });
});

function push(immediate) { ZONES.forEach(z => stage.setTint(z, +inputs[z].value / 100, immediate)); }
stage.load('/assets/models/camry.glb').then(() => {
  const parts = { windshield: ['glass_windshield'], front: ['glass_front_R'], rear: ['glass_rear_R'] };
  pins.forEach(p => { p.info = stage.zoneInfo(parts[p.zone]); });
  push(true); ready = true; stageEl.classList.add('is-ready'); stage.resize(); const f0 = framed('three'); rig.set(f0.pos, f0.look); paintUI(); kick();
}).catch(err => { console.error(err); stageEl.classList.add('is-failed'); });

// ---- управление ----
ZONES.forEach(z => {
  inputs[z].addEventListener('input', () => { stage.setTint(z, +inputs[z].value / 100); stage.setHighlight(z); paintUI(); kick(); });
  inputs[z].addEventListener('change', () => stage.setHighlight(null));
  inputs[z].addEventListener('blur', () => stage.setHighlight(null));
});
$$('.ctrl[data-zone]').forEach(c => {
  c.addEventListener('pointerenter', () => { stage.setHighlight(c.dataset.zone); kick(); });
  c.addEventListener('pointerleave', () => stage.setHighlight(null));
  c.addEventListener('focusin', () => { stage.setHighlight(c.dataset.zone); kick(); });
});
$$('[data-view]').forEach(b => b.addEventListener('click', () => {
  view = b.dataset.view; const v = framed(view);
  rig.flyTo(v.pos, v.look, performance.now(), reduced ? 1 : 1200);
  $$('[data-view]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); kick();
}));
$$('[data-preset]').forEach(b => b.addEventListener('click', () => {
  const p = PRESETS[b.dataset.preset]; ZONES.forEach(z => { inputs[z].value = p[z]; stage.setTint(z, p[z] / 100); });
  paintUI(); kick();
}));
function setCompare(on) {
  cmpBox.hidden = !on; cmpBtn.setAttribute('aria-pressed', String(on));
  stage.setSplit(on ? +cmpRange.value / 100 : -1); cmpLine.style.left = cmpRange.value + '%'; kick();
}
cmpBtn.addEventListener('click', () => setCompare(cmpBox.hidden));
cmpRange.addEventListener('input', () => { stage.setSplit(+cmpRange.value / 100); cmpLine.style.left = cmpRange.value + '%'; kick(); });

$('#viz-to-calc').addEventListener('click', () => document.dispatchEvent(new CustomEvent('xam-tint-to-calc', { detail: values() })));
$('#viz-share').addEventListener('click', async e => {
  const v = values(), url = `${location.origin}${location.pathname}?ws=${v.windshield}&front=${v.front}&rear=${v.rear}#tint`;
  const text = `Примерил тонировку: передняя полусфера ${v.front}%, задняя ${v.rear}%. Посмотри на 3D-модели:`;
  const btn = e.currentTarget;
  try {
    if (navigator.share) { await navigator.share({ title: 'Примерка тонировки - ХАМ AUTO', text, url }); return; }
    await navigator.clipboard.writeText(url);
    const old = btn.textContent; btn.textContent = 'Ссылка скопирована'; btn.disabled = true; setTimeout(() => { btn.textContent = old; btn.disabled = false; }, 1800);
  } catch (_) { /* окно закрыли */ }
});

// ---- рендер ----
const tmp = new THREE.Vector3();
function frame(now) {
  raf = 0; if (!ready || !visible) return;
  const dt = Math.min(.05, (now - last) / 1000 || .016); last = now;
  const moving = rig.update(now);
  if (!moving && !reduced && view === 'three') {                         // очень медленный облёт, пока пользователь не трогает ракурс
    const f = framed('three'), a = Math.sin(now / 6000) * .07, o = f.pos.clone().sub(f.look).applyAxisAngle(V(0, 1, 0), a);
    rig.pos.copy(f.look).add(o); rig._apply();
  }
  // на широком экране сдвигаем машину влево, чтобы её не закрывала панель
  if (stage.W / stage.H > 1.2 && stage.W >= 1000) stage.camera.setViewOffset(stage.W, stage.H, stage.W * .12, 0, stage.W, stage.H); else stage.camera.clearViewOffset();
  stage.render(now, dt);
  pins.forEach(p => {
    const pt = stage.project(p.info.anchor, tmp), f = stage.facing(p.info.anchor, p.info.normal);
    const show = f > .12 && pt.z < 1 && !moving;
    p.el.style.transform = `translate(${pt.x}px, ${pt.y}px)`; p.el.classList.toggle('is-hidden', !show);
    p.el.classList.toggle('is-hl', !!stage.hl[p.zone] && stage.hl[p.zone].target === 1);
  });
  const settling = ZONES.some(z => Math.abs(stage.tint[z] - stage.tintTarget[z]) > 1e-3) || Object.values(stage.hl).some(h => h.amt !== h.target);
  const idleOrbit = !reduced && view === 'three';
  if (moving || settling || idleOrbit) raf = requestAnimationFrame(frame);
}
function kick() { if (!raf && visible && ready) { last = performance.now(); raf = requestAnimationFrame(frame); } }
new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) kick(); else { cancelAnimationFrame(raf); raf = 0; } }, { rootMargin: '120px' }).observe(stageEl);
document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else kick(); });
new ResizeObserver(() => { if (ready && stage.resize()) { if (!rig.active) { const f = framed(view); rig.set(f.pos, f.look); } kick(); } }).observe(stageEl);
paintUI();
