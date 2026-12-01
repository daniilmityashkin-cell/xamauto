/* «Защита зон риска» на 3D-модели Camry.
   Точки на машине → камера плавно подлетает к детали, зона подсвечивается по её
   настоящей геометрии (отдельные поверхности модели, без координатных боксов),
   рядом карточка с объяснением. Предыдущая подсветка гаснет, новая проявляется. */
import { CarStage, THREE, CameraRig } from './car-scene.js?v=32621018';

const root = document.getElementById('prot');
if (!root) throw new Error('no protection block');
const stage3 = root.querySelector('.prot__stage');
const canvas = root.querySelector('.prot__canvas');
const dotsBox = root.querySelector('.prot__dots');
const card = root.querySelector('.prot__card');
const resetBtn = root.querySelector('.prot__reset');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const mobile = matchMedia('(max-width: 760px), (pointer: coarse)').matches;

// dir - откуда смотрим (относительно центра детали), dist - расстояние в метрах
const ZONES = [
  { id: 'hood', name: 'Капот', dir: [.55, .72, .7], dist: 3.7,
    desc: 'Защитная оклейка капота снижает риск сколов от камней и песка - именно капот принимает основной удар на трассе.',
    detail: 'Полная или частичная оклейка (передняя кромка 30-40 см) - состав согласуем под автомобиль.' },
  { id: 'bumper', name: 'Передний бампер', dir: [.55, .22, 1], dist: 3.6,
    desc: 'Плёнка на выбранных участках переднего бампера - от сколов, царапин и следов парковки.',
    detail: 'Стоимость зависит от формы бампера, материала и состава работ.' },
  { id: 'mirrors', name: 'Зеркала', dir: [1, .22, .75], dist: 1.9,
    desc: 'Оклейка корпусов наружных зеркал от мелких повреждений и царапин.',
    detail: 'Возможность подворота краёв уточняется по конструкции корпуса.' },
  { id: 'lights', name: 'Фары', dir: [.75, .25, 1], dist: 2.4,
    desc: 'Прозрачная защитная оклейка оптики - от сколов, песка и помутнения.',
    detail: 'Материал и состав работ подбираются под конкретную фару.' },
  { id: 'fenders', name: 'Передние крылья', dir: [1, .28, .55], dist: 3.3,
    desc: 'Защита передних крыльев за колёсными арками - туда летит песок и щебень из-под колёс.',
    detail: 'Площадь оклейки и обработка краёв согласуются до установки.' },
  { id: 'roof', name: 'Полоса на крышу', dir: [.45, .9, .55], dist: 3.2,
    desc: 'Полоса по передней кромке крыши - защищает от сколов над лобовым стеклом.',
    detail: 'Ширину полосы и состав оклейки согласуем по модели автомобиля.' },
  { id: 'pillars', name: 'Стойки', dir: [1, .42, .6], dist: 3.0,
    desc: 'Оклейка передних стоек кузова - там часто появляются сколы и потёртости.',
    detail: 'Уточним, какие стойки и поверхности входят в услугу.' },
  { id: 'handles', name: 'Под ручками', dir: [1, .16, .22], dist: 2.9,
    desc: 'Зоны под дверными ручками - от царапин ногтями, ключами и кольцами.',
    detail: 'Количество ручек и возможность оклейки зависят от конструкции дверей.' },
  { id: 'sills', name: 'Пороги', dir: [1, .12, .3], dist: 3.8,
    desc: 'Пороги - от потёртостей обувью и мелких царапин при посадке.',
    detail: 'Наружные и внутренние участки - разные зоны, состав уточним при расчёте.' },
  { id: 'loading', name: 'Зона погрузки', dir: [-.5, .26, -1], dist: 3.0,
    desc: 'Верхняя кромка заднего бампера под крышкой багажника. На неё ставят сумки и коробки при погрузке, поэтому здесь чаще всего появляются царапины и потёртости.',
    detail: 'Оклейка кромки сохраняет бампер чистым при каждой загрузке багажника. Состав уточним по автомобилю.' }
];
const HOME = { pos: new THREE.Vector3(5.8, 2.1, 6.1), look: new THREE.Vector3(0, .6, .1) };

const stage = new CarStage(canvas, { mobile, reduced, fov: 30 });
const rig = new CameraRig(stage.camera);
rig.set(HOME.pos, HOME.look);
let ready = false, visible = false, raf = 0, last = 0, active = null, hover = null, hovering = false, homeAngle = 0;
const Y = new THREE.Vector3(0, 1, 0);
const homePos = a => HOME.pos.clone().sub(HOME.look).applyAxisAngle(Y, a).add(HOME.look);
const dots = [];
const v = new THREE.Vector3();

stage.load('/assets/models/camry.glb?v=912f7799').then(() => {
  ZONES.forEach((z, i) => {
    z.info = stage.zoneInfo(z.id);
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'prot__dot is-hidden'; b.dataset.zone = z.id;
    b.setAttribute('aria-label', `${z.name}: показать зону оклейки`);
    b.setAttribute('aria-controls', 'prot-card'); b.setAttribute('aria-expanded', 'false');
    b.innerHTML = `<span class="prot__dot-label mono">${String(i + 1).padStart(2, '0')} · ${z.name}</span>`;
    b.addEventListener('click', () => select(z.id));
    b.addEventListener('pointerenter', () => { if (!active) { hover = z.id; stage.setHighlight(z.id); } });
    b.addEventListener('pointerleave', () => { hover = null; if (!active) stage.setHighlight(null); });
    dotsBox.appendChild(b); dots.push(b);
  });
  ready = true; stage3.classList.add('is-ready'); stage.resize(); kick();
}).catch(err => { console.error(err); stage3.classList.add('is-failed'); });

function viewFor(z) {
  const i = z.info, d = new THREE.Vector3(...z.dir).normalize();
  const look = i.center.clone(); look.y -= .02;
  const dist = z.dist * (stage.W / stage.H < .9 ? 1.45 : 1);
  return { pos: look.clone().addScaledVector(d, dist), look };
}

function select(id, fromList) {
  const z = ZONES.find(z => z.id === id); if (!z || !ready) return;
  active = z; const vw = viewFor(z);
  rig.flyTo(vw.pos, vw.look, performance.now(), reduced ? 1 : 1300);
  stage.setHighlight(z.id);
  const i = ZONES.indexOf(z);
  root.querySelector('#prot-num').textContent = `${String(i + 1).padStart(2, '0')} / ${String(ZONES.length).padStart(2, '0')}`;
  root.querySelector('#prot-title').textContent = z.name;
  const price = window.XamProtectionPrices.zones[z.id].price;
  root.querySelector('#prot-price').textContent = `от ${price.toLocaleString('ru-RU')} ₽${z.id === 'handles' ? ' за одну ручку' : ''}`;
  root.querySelector('#prot-desc').textContent = z.desc;
  root.querySelector('#prot-detail').textContent = z.detail;
  card.hidden = false; resetBtn.hidden = false; stage3.classList.add('is-zoomed');
  dots.forEach(d => d.setAttribute('aria-expanded', String(d.dataset.zone === id)));
  root.querySelectorAll('.prot__list button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.zone === id)));
  if (fromList) card.focus({ preventScroll: true });
  if (stage.W / stage.H < .9) stage3.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
  kick();
}
function reset(focus) {
  const prev = active; active = null;
  rig.flyTo(homePos(homeAngle), HOME.look, performance.now(), reduced ? 1 : 1300); stage.setHighlight(null);
  card.hidden = true; resetBtn.hidden = true; stage3.classList.remove('is-zoomed');
  dots.forEach(d => d.setAttribute('aria-expanded', 'false'));
  root.querySelectorAll('.prot__list button').forEach(b => b.setAttribute('aria-pressed', 'false'));
  if (focus && prev) root.querySelector(`.prot__dot[data-zone="${prev.id}"]`)?.focus({ preventScroll: true });
  kick();
}
root.querySelectorAll('.prot__list button').forEach(b => {
  b.addEventListener('click', () => select(b.dataset.zone, true));
  b.addEventListener('pointerenter', () => { if (!active) { stage.setHighlight(b.dataset.zone); kick(); } });
  b.addEventListener('pointerleave', () => { if (!active) stage.setHighlight(null); });
});
resetBtn.addEventListener('click', () => reset());
root.querySelector('.prot__close').addEventListener('click', () => reset(true));
root.addEventListener('keydown', e => { if (e.key === 'Escape' && active) { e.preventDefault(); reset(true); } });

function frame(now) {
  raf = 0;
  if (!ready || !visible) return;
  const dt = Math.min(.05, (now - last) / 1000 || .016); last = now;
  const moving = rig.update(now);
  if (!active && !moving && !reduced) {                  // медленный облёт: показывает все точки; стоит на месте, пока курсор над сценой
    if (!hovering) homeAngle += dt * .16;
    rig.pos.copy(homePos(homeAngle)); rig._apply();
  }
  // вертикальный экран: деталь поднимаем в верхнюю часть кадра, снизу - карточка с описанием
  if (stage.W / stage.H < .9 && active) stage.camera.setViewOffset(stage.W, stage.H, 0, stage.H * .2, stage.W, stage.H);
  else stage.camera.clearViewOffset();
  stage.render(now, dt);
  // метки: проекция якорей на зоны; прячем те, что смотрят от камеры
  ZONES.forEach((z, i) => {
    const p = stage.project(z.info.anchor, v), f = stage.facing(z.info.anchor, z.info.normal);
    const show = f > .08 && p.z < 1 && (!active || active === z) && !moving;
    const d = dots[i]; d.style.transform = `translate(${p.x}px, ${p.y}px)`;
    d.classList.toggle('is-hidden', !show); d.tabIndex = show ? 0 : -1;
  });
  raf = requestAnimationFrame(frame);
}
function kick() { if (!raf && visible && ready) { last = performance.now(); raf = requestAnimationFrame(frame); } }
new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) kick(); else { cancelAnimationFrame(raf); raf = 0; } }, { rootMargin: '120px' }).observe(stage3);
document.addEventListener('visibilitychange', () => { if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else kick(); });
new ResizeObserver(() => { if (ready) { stage.resize(); if (active) { const vw = viewFor(active); rig.set(vw.pos, vw.look); } } }).observe(stage3);

stage3.addEventListener('pointerenter', () => { hovering = true; });
stage3.addEventListener('pointerleave', () => { hovering = false; });
