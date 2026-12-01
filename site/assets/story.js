/* Скролл-история: Camry в студии. Камера плывёт по сплайну между ракурсами глав
   (мягкий разгон и торможение, горизонт не наклоняется), стёкла тонируются прямо
   на модели, зона главы мягко подсвечивается. Положение камеры - функция только
   прогресса прокрутки, поэтому вперёд и назад всё выглядит одинаково. */
import { CarStage, THREE, Damper, clamp } from './car-scene.js?v=32621018';

const section = document.getElementById('story');
const canvas = section && section.querySelector('.story__canvas');
if (!section || !canvas) throw new Error('no story');

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const mobile = matchMedia('(max-width: 760px), (pointer: coarse)').matches;
const chapters = [...section.querySelectorAll('.chapter')];
const hudN = section.querySelector('[data-hud-n]');
const hudBar = section.querySelector('[data-hud-bar]');

// pos/look - метры (перед машины = +Z, правый борт = +X); vlt - светопропускание плёнки по зонам
const KEYS = [
  { pos: [6.9, 1.55, 6.7], look: [0, .6, .1], side: 1, focus: null,         vlt: { front: .92, rear: .92, windshield: .92 } },
  { pos: [4.5, 1.3, 1.9], look: [.8, 1.0, .35], side: -1, focus: 'front',    vlt: { front: .7, rear: .92, windshield: .92 } },
  { pos: [5.2, 1.7, -5.7], look: [.4, 1.0, -1.0], side: 1, focus: 'rear',   vlt: { front: .7, rear: .06, windshield: .92 } },
  { pos: [1.6, 1.85, 5.3], look: [0, 1.1, .75], side: -1, focus: 'windshield', vlt: { front: .7, rear: .06, windshield: .78 } },
  { pos: [2.7, .9, 4.9], look: [.62, .72, 2.2], side: 1, focus: 'lights',    vlt: { front: .7, rear: .06, windshield: .78 } },
  { pos: [-6.8, 1.55, 6.0], look: [0, .6, .1], side: -1, focus: null,        vlt: { front: .7, rear: .06, windshield: .78 } }
];
const N = KEYS.length - 1;
// множитель дистанции камеры для вертикального экрана (по главам)
const MOB = [1.75, 1.9, 1.75, 1.6, 1.65, 1.75];
// сдвиг кадра вверх на вертикальном экране (доля высоты): машина стоит по центру свободной зоны над карточкой
const MOBY = [.09, .18, .16, .17, .17, .09];
const posCurve = new THREE.CatmullRomCurve3(KEYS.map(k => new THREE.Vector3(...k.pos)), false, 'centripetal');
const lookCurve = new THREE.CatmullRomCurve3(KEYS.map(k => new THREE.Vector3(...k.look)), false, 'centripetal');

const stage = new CarStage(canvas, { mobile, reduced, fov: 28 });
const progress = new Damper(0, .55);
let target = 0, shift = 1, running = false, raf = 0, last = 0, ready = false;
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
const ease = t => t * t * t * (t * (t * 6 - 15) + 10);     // smootherstep: очень мягкие входы и выходы

stage.load('/assets/models/camry.glb?v=912f7799').then(() => {
  ready = true; section.classList.add('is-ready');
  readScroll(); progress.snap(target); start();
}).catch(err => { console.error(err); section.classList.add('is-failed'); });

function readScroll() {
  const r = section.getBoundingClientRect(), total = section.offsetHeight - innerHeight;
  const p = clamp(-r.top / total, 0, 1);
  target = p * N; progress.target = target;
  const i = Math.round(target);
  chapters.forEach((c, k) => c.classList.toggle('is-active', k === i));
  if (hudN) hudN.textContent = String(i).padStart(2, '0');
  if (hudBar) hudBar.style.transform = `scaleX(${p})`;
  section.classList.toggle('is-pinned', r.top <= 1 && r.bottom >= innerHeight - 1);
}
addEventListener('scroll', readScroll, { passive: true });

function frame(now) {
  raf = requestAnimationFrame(frame);
  const dt = Math.min(.05, (now - last) / 1000 || .016); last = now;
  const p = reduced ? target : progress.step(dt);
  const i = Math.min(N - 1, Math.max(0, Math.floor(p))), f = ease(clamp(p - i, 0, 1)), t = (i + f) / N;
  posCurve.getPoint(t, camPos); lookCurve.getPoint(t, camLook);
  if (!reduced) { camPos.y += Math.sin(now / 2300) * .012; camPos.x += Math.sin(now / 3100) * .01; }   // еле заметное «дыхание» оператора
  if (stage.W / stage.H < .9) {                         // вертикальный экран: отодвигаем камеру, чтобы машина целиком помещалась над карточкой
    const ka = MOB[i], kb = MOB[i + 1], m = ka + (kb - ka) * f;
    camPos.sub(camLook).multiplyScalar(m).add(camLook);
  }
  stage.camera.position.copy(camPos); stage.camera.up.set(0, 1, 0); stage.camera.lookAt(camLook);

  const a = KEYS[i], b = KEYS[i + 1];
  for (const z of ['front', 'rear', 'windshield']) stage.setTint(z, a.vlt[z] + (b.vlt[z] - a.vlt[z]) * f);
  const near = Math.round(p), dist = Math.abs(p - near);
  stage.setHighlight(dist < .3 ? KEYS[near].focus : null);

  // сдвигаем кадр, чтобы машина оставалась в свободной от текста половине экрана
  shift += ((a.side + (b.side - a.side) * f) - shift) * (reduced ? 1 : .1);
  const W = stage.W, H = stage.H;
  if (W / H < .9) stage.camera.setViewOffset(W, H, 0, H * (MOBY[i] + (MOBY[i + 1] - MOBY[i]) * f), W, H);
  else stage.camera.setViewOffset(W, H, -shift * W * .17, 0, W, H);
  stage.render(now, dt);
}
function start() {
  const io = new IntersectionObserver(([e]) => {
    if (e.isIntersecting && !running) { running = true; last = performance.now(); raf = requestAnimationFrame(frame); }
    else if (!e.isIntersecting && running) { running = false; cancelAnimationFrame(raf); }
  });
  io.observe(section);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { cancelAnimationFrame(raf); running = false; }
    else if (ready) { running = true; last = performance.now(); raf = requestAnimationFrame(frame); }
  });
}
new ResizeObserver(() => { if (ready && stage.resize()) readScroll(); }).observe(canvas);
