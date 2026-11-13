/* Скролл-история: крупная 3D-машина в тёмном боксе. По мере прокрутки камера
   подлетает к стеклу, о котором идёт речь, стёкла темнеют, глава сменяется.
   three.js лежит локально (assets/vendor/three), модель — assets/models/car.glb.
   Другая модель (например, купленная BMW M4): положите glb и поправьте ZONES. */
import * as THREE from './vendor/three/three.module.min.js';
import { GLTFLoader } from './vendor/three/GLTFLoader.js';
import { RoomEnvironment } from './vendor/three/RoomEnvironment.js';
import { MeshoptDecoder } from './vendor/three/meshopt_decoder.module.js';

const section = document.getElementById('story');
const canvas = section && section.querySelector('.story__canvas');
if (!section || !canvas) throw new Error('no story');

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const mobile = matchMedia('(max-width: 760px), (pointer: coarse)').matches;
const chapters = [...section.querySelectorAll('.chapter')];
const hudN = section.querySelector('[data-hud-n]');
const hudBar = section.querySelector('[data-hud-bar]');

// Имена узлов модели → зоны тонировки
const ZONES = {
  windshield: ['BodyWindshield'],
  front: ['BodyDoorLWindow', 'BodyDoorRWindow'],
  rear: ['BodyWindowsRearSides', 'BodyRearwindow'],
  lights: ['BodyHeadlights']
};

// Ключевые кадры по главам: позиция камеры, точка взгляда, поворот машины,
// какая зона в фокусе и светопропускание каждой зоны (1 = без плёнки).
const KEYS = [
  { pos: [7.2, 1.8, 6.6], look: [0, .5, .2], rot: -.35, side: 1, focus: null,         vlt: { front: 1, rear: 1, windshield: 1 } },
  { pos: [5.6, 1.5, 1.4], look: [.3, .95, .45], rot: 0, side: -1, focus: 'front',      vlt: { front: .75, rear: 1, windshield: 1 } },
  { pos: [4.2, 1.5, -4.6], look: [0, .8, -1.1], rot: .1, side: 1, focus: 'rear',      vlt: { front: .75, rear: .05, windshield: 1 } },
  { pos: [1.2, 2.4, 5.4], look: [0, .95, .9], rot: 0, side: -1, focus: 'windshield', vlt: { front: .75, rear: .05, windshield: .8 } },
  { pos: [2.2, .8, 4.8], look: [.55, .55, 2.15], rot: -.1, side: 1, focus: 'lights',  vlt: { front: .75, rear: .05, windshield: .8 } },
  { pos: [-7, 1.6, 6.4], look: [0, .5, .2], rot: .25, side: -1, focus: null,        vlt: { front: .75, rear: .05, windshield: .8 } }
];

const renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.25 : 1.6));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = !mobile;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0c0e);
scene.fog = new THREE.Fog(0x0b0c0e, 9, 22);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = .7;

const camera = new THREE.PerspectiveCamera(30, 1, .1, 60);

// Свет: длинная потолочная лампа (как в боксе) + контровые
const key = new THREE.SpotLight(0xffffff, 13, 20, .62, 1, 1.4);
key.position.set(0, 7, 1); key.target.position.set(0, 0, .2);
key.castShadow = !mobile; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -.0004; key.shadow.radius = 6;
scene.add(key, key.target);
const rimL = new THREE.DirectionalLight(0xffffff, 1.6); rimL.position.set(-6, 2.5, -4); scene.add(rimL);
const rimR = new THREE.DirectionalLight(0xffffff, 1.1); rimR.position.set(6, 2, -3); scene.add(rimR);
// светящаяся полоса под потолком — отражается в лаке
const strip = new THREE.Mesh(new THREE.PlaneGeometry(.35, 7), new THREE.MeshBasicMaterial({ color: 0xffffff }));
strip.position.set(0, 4.2, .2); strip.rotation.x = Math.PI / 2; scene.add(strip);

// Пол: тёмный, полуглянцевый
const floor = new THREE.Mesh(new THREE.CircleGeometry(14, 64),
  new THREE.MeshStandardMaterial({ color: 0x0a0b0c, roughness: .62, metalness: .25, envMapIntensity: .18 }));
floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);

const carRoot = new THREE.Group(); scene.add(carRoot);
const zoneMats = {};       // зона → материал стекла
let headlightMats = [];

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
loader.load('/assets/models/car.glb', gltf => {
  const car = gltf.scene;
  const paint = new THREE.MeshPhysicalMaterial({ color: 0x2b2c30, metalness: .85, roughness: .3, clearcoat: 1, clearcoatRoughness: .03 });
  const zoneOf = o => { for (let p = o; p; p = p.parent) for (const z in ZONES) if (ZONES[z].includes(p.name)) return z; return null; };
  const glass = z => zoneMats[z] || (zoneMats[z] = new THREE.MeshPhysicalMaterial({
    color: 0x0a0b0d, metalness: .1, roughness: .02, clearcoat: 1, transparent: true, opacity: .25,
    emissive: 0xffffff, emissiveIntensity: 0, envMapIntensity: 1.6, depthWrite: false
  }));
  car.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    const n = o.material.name || '';
    const z = zoneOf(o);
    if (z === 'lights') { o.material = o.material.clone(); headlightMats.push(o.material); return; }
    if (z) { o.material = glass(z); o.castShadow = false; return; }
    if (/^Paint/.test(n)) o.material = paint;
    else if (n === 'Glass') o.material = glass('other');
  });
  carRoot.add(car);
  section.classList.add('is-ready');
  resize(); start();
}, undefined, () => section.classList.add('is-failed'));

// ---------- прокрутка → прогресс по главам ----------
let target = 0, cur = 0;
const N = KEYS.length - 1;
function readScroll() {
  const r = section.getBoundingClientRect();
  const total = section.offsetHeight - innerHeight;
  const p = Math.min(1, Math.max(0, -r.top / total));
  target = p * N;
  const i = Math.round(target);
  chapters.forEach((c, k) => c.classList.toggle('is-active', k === i));
  if (hudN) hudN.textContent = String(i).padStart(2, '0');
  if (hudBar) hudBar.style.transform = `scaleX(${p})`;
}
addEventListener('scroll', readScroll, { passive: true });

const ease = t => t * t * (3 - 2 * t);
const v3 = new THREE.Vector3(), look = new THREE.Vector3(), camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
function frameAt(p) {
  const i = Math.min(N - 1, Math.floor(p)), f = ease(p - i), a = KEYS[i], b = KEYS[i + 1];
  v3.fromArray(a.pos).lerp(look.fromArray(b.pos), f); const pos = v3.clone();
  const lk = new THREE.Vector3().fromArray(a.look).lerp(new THREE.Vector3().fromArray(b.look), f);
  const rot = a.rot + (b.rot - a.rot) * f;
  const side = a.side + (b.side - a.side) * f;
  const vlt = {}; for (const z of ['front', 'rear', 'windshield']) vlt[z] = a.vlt[z] + (b.vlt[z] - a.vlt[z]) * f;
  // фокус: насколько близко мы к главе с этой зоной
  const near = Math.round(p), dist = Math.abs(p - near), focus = KEYS[near].focus, glow = focus ? Math.max(0, 1 - dist * 2.5) : 0;
  return { pos, lk, rot, side, vlt, focus, glow };
}

let W = 1, H = 1, shift = 0;
function resize() {
  const w = W = canvas.clientWidth, h = H = canvas.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = w / h < .8 ? 44 : 30;       // на вертикальном экране шире угол
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize, { passive: true });

let running = false, raf = 0, t0 = performance.now(), first = true;
// Адаптивное качество: если кадры дольше ~45 мс, снижаем разрешение рендера.
let pr = renderer.getPixelRatio(), slow = 0, lastNow = 0;
function adapt(now) {
  const dt = now - lastNow; lastNow = now;
  if (dt > 45 && dt < 1000) slow++; else slow = Math.max(0, slow - 1);
  if (slow > 20 && pr > .7) { pr *= .8; renderer.setPixelRatio(pr); resize(); slow = 0; }
}
function tick(now) {
  raf = requestAnimationFrame(tick);
  adapt(now);
  const k = reduced || first ? 1 : .075;
  cur += (target - cur) * k;
  const s = frameAt(cur);
  // на вертикальном экране камера дальше, чтобы машина целиком помещалась в кадр
  if (W / H < .9) s.pos.sub(s.lk).multiplyScalar(1.55).add(s.lk);
  camPos.lerp(s.pos, first ? 1 : (reduced ? 1 : .09)); camLook.lerp(s.lk, first ? 1 : (reduced ? 1 : .09));
  first = false;
  const idle = reduced ? 0 : Math.sin((now - t0) / 4200) * .05;           // лёгкое «дыхание» машины
  const spin = !reduced && cur > N - .5 ? (now - t0) / 9000 : 0;          // в финале — поворотный стол
  carRoot.rotation.y = s.rot + idle + spin;
  camera.position.copy(camPos); camera.lookAt(camLook);
  // сдвигаем кадр, чтобы машина стояла в свободной от текста половине экрана
  shift += (s.side - shift) * (reduced ? 1 : .08);
  if (W / H < .9) camera.setViewOffset(W, H, 0, H * .16, W, H);
  else camera.setViewOffset(W, H, -shift * W * .17, 0, W, H);
  const pulse = reduced ? 1 : .6 + .4 * Math.sin(now / 380);
  for (const z of ['front', 'rear', 'windshield']) {
    const m = zoneMats[z]; if (!m) continue;
    const v = s.vlt[z];                                  // 1 → прозрачно, .05 → почти чёрное
    m.opacity = .22 + (1 - Math.pow(v, .55)) * .74;
    m.emissiveIntensity = s.focus === z ? .07 * s.glow * pulse : 0;
  }
  headlightMats.forEach(m => { m.emissive && m.emissive.set(0xffffff); m.emissiveIntensity = s.focus === 'lights' ? 1.5 + 2.5 * s.glow * pulse : .6; });
  renderer.render(scene, camera);
}
function start() {
  readScroll();
  const io = new IntersectionObserver(([e]) => {
    if (e.isIntersecting && !running) { running = true; raf = requestAnimationFrame(tick); }
    else if (!e.isIntersecting && running) { running = false; cancelAnimationFrame(raf); }
  });
  io.observe(section);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { cancelAnimationFrame(raf); running = false; }
    else { running = true; raf = requestAnimationFrame(tick); }
  });
}
