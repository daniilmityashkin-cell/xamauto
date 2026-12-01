/* Общий движок 3D-сцены: Toyota Camry 2020 в студии.
   - студийный свет из больших софтбоксов (карта окружения собирается из них же,
     поэтому отражения на лаке - это настоящие полосы света);
   - стёкла и зоны оклейки - отдельная геометрия модели (см. build-camry.mjs),
     никаких боксов по координатам;
   - плёнка = физическая модель: затемнение того, что видно сквозь стекло, при полных
     отражениях (кастомный блендинг ONE / ONE_MINUS_SRC_ALPHA);
   - подсветка зон - слой поверх той же геометрии с мягким появлением и затуханием. */
import * as THREE from './vendor/three/three.module.min.js?v=512c8b83';
import { GLTFLoader } from './vendor/three/GLTFLoader.js?v=f925eacd';
import { MeshoptDecoder } from './vendor/three/meshopt_decoder.module.js?v=56d88825';

export { THREE };

// зона → узлы модели
export const ZONE_NODES = {
  windshield: ['glass_windshield'],
  front: ['glass_front_L', 'glass_front_R'],
  rear: ['glass_rear_L', 'glass_rear_R', 'glass_back'],
  lights: ['glass_head_L', 'glass_head_R'],
  hood: ['zone_hood'],
  bumper: ['zone_bumper'],
  mirrors: ['zone_mirrors_L', 'zone_mirrors_R'],
  fenders: ['zone_fenders_L', 'zone_fenders_R'],
  roof: ['zone_roof'],
  pillars: ['zone_pillars_L', 'zone_pillars_R'],
  handles: ['zone_handles_L', 'zone_handles_R'],
  sills: ['zone_sills_L', 'zone_sills_R'],
  loading: ['zone_loading']
};
export const TINT_ZONES = ['windshield', 'front', 'rear'];
const INTERIOR_LIFT = 3.6, INTERIOR_AO = 1, INTERIOR_FILL = 1.7, INTERIOR_KEY = 2.6;

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* Критически демпфированная пружина: плавный разгон и торможение без перелёта.
   Одинаково работает при движении вперёд и назад. */
export class Damper {
  constructor(v = 0, time = .35) { this.v = v; this.target = v; this.vel = 0; this.time = time; }
  step(dt) {
    const o = 2 / this.time, x = o * dt, e = 1 / (1 + x + .48 * x * x + .235 * x * x * x);
    const d = this.v - this.target, tmp = (this.vel + o * d) * dt;
    this.vel = (this.vel - o * tmp) * e; this.v = this.target + (d + tmp) * e;
    return this.v;
  }
  snap(v) { this.v = this.target = v; this.vel = 0; }
}

function studioEnvironment(renderer) {
  const env = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.BoxGeometry(44, 18, 44), new THREE.MeshBasicMaterial({ color: 0x040405, side: THREE.BackSide }));
  room.position.y = 8; env.add(room);
  const panel = (w, h, x, y, z, i, down) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color().setScalar(i), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    if (down) m.rotation.x = Math.PI / 2; else m.lookAt(0, y, 0);
    env.add(m);
  };
  panel(9, 12, 0, 8.4, 0, .95, true);                                    // большой верхний рассеиватель
  [-2.6, 0, 2.6].forEach(x => panel(.9, 15, x, 7.4, 0, 6.5, true));         // длинные потолочные лампы
  panel(10, 5.5, -9.5, 3.4, 0, 2.4);                                      // левый софтбокс
  panel(7, 4.5, 9.5, 3.2, 1, 1.7);                                        // правый софтбокс
  panel(.7, 6.5, -4.5, 3.2, -10, 5.5); panel(.7, 6.5, 4.5, 3.2, -10, 5.5); // контровые полосы
  panel(.7, 5.5, -5, 3, 10, 3); panel(.7, 5.5, 5, 3, 10, 3);               // передние полосы
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(env, .02).texture;
  pm.dispose();
  return tex;
}

function wallTexture() {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#08090b'; g.fillRect(0, 0, c.width, c.height);
  const panels = 24, w = c.width / panels;
  for (let i = 0; i < panels; i++) {
    const x = i * w;
    const sh = g.createLinearGradient(x, 0, x + w, 0);
    sh.addColorStop(0, 'rgba(255,255,255,.05)'); sh.addColorStop(.5, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(0,0,0,.25)');
    g.fillStyle = sh; g.fillRect(x, 0, w, c.height);
    if (i % 3 === 0) {                                      // световые линии между панелями
      const lg = g.createLinearGradient(x - 14, 0, x + 14, 0);
      lg.addColorStop(0, 'rgba(210,216,226,0)'); lg.addColorStop(.5, 'rgba(210,216,226,.55)'); lg.addColorStop(1, 'rgba(210,216,226,0)');
      g.fillStyle = lg; g.fillRect(x - 14, 40, 28, 360);
    }
  }
  const v = g.createLinearGradient(0, 0, 0, c.height);
  v.addColorStop(0, 'rgba(5,6,7,1)'); v.addColorStop(.28, 'rgba(5,6,7,0)'); v.addColorStop(.72, 'rgba(5,6,7,0)'); v.addColorStop(1, 'rgba(5,6,7,1)');
  g.fillStyle = v; g.fillRect(0, 0, c.width, c.height);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

function floorFadeTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'), r = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  r.addColorStop(0, 'rgb(150,150,150)'); r.addColorStop(.35, 'rgb(190,190,190)'); r.addColorStop(.75, 'rgb(245,245,245)'); r.addColorStop(1, 'rgb(255,255,255)');
  g.fillStyle = r; g.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(c);
}

function contactShadowTexture() {
  const W = 512, H = 1024, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const X = x => (x / 2.6 + .5) * W, Y = z => (z / 6.2 + .5) * H;   // верх холста = зад машины
  const blob = (cx, cy, rx, ry, a, blur) => {
    g.save(); g.filter = `blur(${blur}px)`; g.fillStyle = `rgba(0,0,0,${a})`;
    g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); g.fill(); g.restore();
  };
  blob(X(0), Y(0), X(.93) - X(0), Y(2.2) - Y(0), .55, 34);          // общая мягкая тень под кузовом
  blob(X(0), Y(0), X(.8) - X(0), Y(1.9) - Y(0), .5, 18);
  for (const [x, z] of [[.8, 1.48], [-.8, 1.48], [.8, -1.35], [-.8, -1.35]]) blob(X(x), Y(z), 22, 52, .85, 7); // контакт колёс
  return new THREE.CanvasTexture(c);
}

function highlightMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uAmt: { value: 0 }, uTime: { value: 0 } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: `varying vec3 vW; varying vec3 vN; varying vec3 vV;
      void main(){ vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
        vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform float uAmt, uTime; varying vec3 vW; varying vec3 vN; varying vec3 vV;
      void main(){
        float scan = .5 + .5 * sin((vW.y * 1.3 + vW.z * .8 + vW.x * .4) * 34. - uTime * 2.4);
        float fres = pow(1. - abs(dot(normalize(vN), vV)), 2.2);
        float a = min(.7, uAmt * (.26 + .2 * scan + .38 * fres));
        gl_FragColor = vec4(vec3(.86, .92, 1.), a);
      }`
  });
}

export class CarStage {
  constructor(canvas, { mobile = false, reduced = false, fov = 30, exposure = 1 } = {}) {
    this.canvas = canvas; this.mobile = mobile; this.reduced = reduced;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.pr = Math.min(devicePixelRatio || 1, mobile ? 2 : 1.75);
    this.prMin = mobile ? 1.25 : .75;
    r.setPixelRatio(this.pr);
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = exposure;
    r.shadowMap.enabled = !mobile; r.shadowMap.type = THREE.PCFSoftShadowMap;
    const scene = this.scene = new THREE.Scene();
    scene.background = new THREE.Color(0x050506);
    scene.fog = new THREE.Fog(0x050506, 11, 26);
    scene.environment = studioEnvironment(r);
    scene.environmentIntensity = 1;
    this.camera = new THREE.PerspectiveCamera(fov, 1, .08, 60);
    this.baseFov = fov;
    this.time = 0; this.slow = 0;
    this.tint = { windshield: .92, front: .92, rear: .92 };
    this.tintTarget = { ...this.tint };
    this.tintDamp = { windshield: new Damper(.92, .25), front: new Damper(.92, .25), rear: new Damper(.92, .25) };
    this.hl = {}; this.parts = {};
    this.split = { value: -1 };
    this.resX = { value: 1 };
    this.baseAlpha = { value: .08 };
    this._buildStudio();
  }

  _buildStudio() {
    const s = this.scene;
    // стены-циклорама: вертикальные световые линии дают глубину и параллакс за машиной
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(13, 13, 9, 72, 1, true), new THREE.MeshBasicMaterial({ map: wallTexture(), side: THREE.BackSide, fog: false }));
    wall.position.y = 3.6; s.add(wall);
    // пол: глянцевый, полупрозрачный - сквозь него видно отражение машины
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x0a0b0d, roughness: .3, metalness: .15, envMapIntensity: .2, transparent: !this.mobile, alphaMap: this.mobile ? null : floorFadeTexture() });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(13, 96), floorMat);
    floor.rotation.x = -Math.PI / 2; floor.renderOrder = 1; s.add(floor);
    // мягкая тень от ключевого света (десктоп) и «посадка» колёс (везде)
    if (!this.mobile) {
      const sh = new THREE.Mesh(new THREE.CircleGeometry(7, 48), new THREE.ShadowMaterial({ opacity: .38 }));
      sh.rotation.x = -Math.PI / 2; sh.position.y = .002; sh.receiveShadow = true; sh.renderOrder = 2; s.add(sh);
    }
    const contact = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 6.2), new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, depthWrite: false }));
    contact.rotation.x = -Math.PI / 2; contact.position.y = .004; contact.renderOrder = 3; s.add(contact);
    // свет: мягкий ключ сверху + слабый заполняющий, остальное делает карта окружения
    const key = new THREE.SpotLight(0xffffff, 55, 24, .55, 1, 1.6);
    key.position.set(1.5, 8, 2.5); key.target.position.set(0, 0, .2);
    key.castShadow = !this.mobile; key.shadow.mapSize.set(1536, 1536); key.shadow.bias = -.0003; key.shadow.normalBias = .02; key.shadow.radius = 7;
    s.add(key, key.target);
    const fill = new THREE.DirectionalLight(0xdfe6f2, .35); fill.position.set(-6, 2.5, 5); s.add(fill);
    const rim = new THREE.DirectionalLight(0xffffff, .8); rim.position.set(5, 2.8, -7); s.add(rim);
  }

  async load(url) {
    const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await new Promise((res, rej) => loader.load(url, res, undefined, rej));
    const car = this.car = gltf.scene;
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const paint = new THREE.MeshPhysicalMaterial({ color: 0x24262a, metalness: .92, roughness: .38, clearcoat: 1, clearcoatRoughness: .02, envMapIntensity: 1.0 });
    this.glass = {
      windshield: this._glassMaterial(), front: this._glassMaterial(), rear: this._glassMaterial()
    };
    const glassOf = n => n === 'glass_windshield' ? 'windshield' : /^glass_front/.test(n) ? 'front' : /^glass_(rear|back)/.test(n) ? 'rear' : null;
    car.traverse(o => {
      if (!o.isMesh) return;
      this.parts[o.name] = o;
      const mm = Array.isArray(o.material) ? o.material[0] : o.material;
      if (mm && mm.name === 'metal_white') {                                      // номерной знак: матовый белый пластик, а не зеркало
        const pm = mm.clone(); pm.metalness = 0; pm.roughness = .42; pm.envMapIntensity = .7; pm.emissive = new THREE.Color(.5, .5, .5); pm.emissiveMap = pm.map; pm.emissiveIntensity = .22;
        pm.map.anisotropy = maxAniso; o.material = pm; o.castShadow = o.receiveShadow = true; return;
      }
      const n = o.name, mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach(m => { for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) if (m[k]) m[k].anisotropy = maxAniso; if (m.envMapIntensity !== undefined) m.envMapIntensity = .95; });
      if (n.startsWith('zone_')) { o.visible = false; return; }                  // только геометрия для подсветки
      if (n === 'interior') {                                                    // салон: своё мягкое освещение «изнутри» по нормалям + запечённые тени и текстура кожи -
        const m = (Array.isArray(o.material) ? o.material[0] : o.material).clone();   // сиденья, торпедо и обшивка читаются объёмными, а не силуэтом
        m.color = new THREE.Color(INTERIOR_LIFT, INTERIOR_LIFT, INTERIOR_LIFT); m.aoMapIntensity = INTERIOR_AO; m.envMapIntensity = 1.6;
        m.metalness = 0; m.metalnessMap = null; m.roughness = .75;                // в исходнике салон помечен металлом - из-за этого он был чёрным
        m.onBeforeCompile = sh => {
          sh.fragmentShader = sh.fragmentShader.replace('#include <aomap_fragment>', `#include <aomap_fragment>
            {
              vec3 nW = inverseTransformDirection( normal, viewMatrix );
              float hemi = nW.y * .5 + .5;
              float key = clamp( dot( nW, normalize( vec3( -.25, .85, .45 ) ) ), 0., 1. );
              float key2 = clamp( dot( nW, normalize( vec3( .6, .35, -.7 ) ) ), 0., 1. );
              float occ = 1.0;
              #ifdef USE_AOMAP
                occ = ambientOcclusion;
              #endif
              reflectedLight.directDiffuse += diffuseColor.rgb * occ * ( ${INTERIOR_FILL.toFixed(3)} * ( .35 + .65 * hemi ) + ${INTERIOR_KEY.toFixed(3)} * key + ${(INTERIOR_KEY * .5).toFixed(3)} * key2 );
            }`);
        };
        o.material = m; o.castShadow = false; o.receiveShadow = false; o.renderOrder = 2; return;
      }
      if (n === 'Paint_Color_BD') { o.material = paint; o.castShadow = o.receiveShadow = true; return; }
      const g = glassOf(n);
      if (g) { o.material = this.glass[g]; o.renderOrder = 6; return; }
      if (/^glass_/.test(n) || /Index_0_2/.test(n)) { o.renderOrder = 5; return; }   // фары и прочая оптика: родной материал
      o.castShadow = o.receiveShadow = true;
    });
    // отражение в полу: зеркальная копия до создания подсветки
    if (!this.mobile) {
      this.mirror = new THREE.Group(); this.mirror.scale.y = -1;
      const copy = car.clone(true);
      copy.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = false; if (/^zone_/.test(o.name)) o.visible = false; } });
      this.mirror.add(copy); this.scene.add(this.mirror);
    }
    // слои подсветки по геометрии зон
    for (const [zone, names] of Object.entries(ZONE_NODES)) {
      const mat = highlightMaterial(); const meshes = [];
      for (const n of names) {
        const src = this.parts[n]; if (!src) { console.warn('no part', n); continue; }
        const ov = new THREE.Mesh(src.geometry, mat); ov.renderOrder = 20; ov.frustumCulled = false; ov.visible = false;
        src.parent.add(ov); ov.position.copy(src.position); ov.quaternion.copy(src.quaternion); ov.scale.copy(src.scale);
        meshes.push(ov);
      }
      this.hl[zone] = { mat, meshes, amt: 0, target: 0 };
    }
    this.scene.add(car);
    this.setTint('windshield', this.tint.windshield, true); this.setTint('front', this.tint.front, true); this.setTint('rear', this.tint.rear, true);
    this.resize();
    return car;
  }

  _glassMaterial() {
    const m = new THREE.MeshPhysicalMaterial({
      color: 0x020203, metalness: 0, roughness: .035, transparent: true, opacity: .1, side: THREE.DoubleSide, depthWrite: false,
      envMapIntensity: .8, clearcoat: .25, clearcoatRoughness: .02, specularIntensity: .75,
    });
    m.forceSinglePass = true;       // двусторонняя сетка рисуется за один проход: без двойного затемнения и мерцания
    const split = this.split, resX = this.resX, base = this.baseAlpha;
    m.onBeforeCompile = sh => {
      sh.uniforms.uSplit = split; sh.uniforms.uResX = resX; sh.uniforms.uBase = base;
      sh.fragmentShader = 'uniform float uSplit; uniform float uResX; uniform float uBase;\n' + sh.fragmentShader.replace('#include <alphamap_fragment>',
        '#include <alphamap_fragment>\n if (uSplit >= 0. && gl_FragCoord.x < uSplit * uResX) diffuseColor.a = uBase;');
    };
    return m;
  }

  // светопропускание плёнки 0..1 → непрозрачность затемнения
  setTint(zone, v, immediate) {
    this.tintTarget[zone] = clamp(v, .03, .97);
    if (immediate) { this.tint[zone] = this.tintTarget[zone]; this.tintDamp[zone].snap(this.tint[zone]); this._applyTint(zone); }
  }
  _applyTint(zone) { if (this.glass) this.glass[zone].opacity = clamp(1 - Math.pow(this.tint[zone], 1.5), .05, .98); }   // чем светлее плёнка, тем точнее заметна разница
  setSplit(frac) { this.split.value = frac; }
  setHighlight(zone) { for (const [z, h] of Object.entries(this.hl)) h.target = z === zone ? 1 : 0; }

  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (!w || !h) return false;
    this.renderer.setPixelRatio(this.pr); this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = w / h < .9 ? this.baseFov * 1.45 : this.baseFov;
    this.camera.updateProjectionMatrix();
    this.W = w; this.H = h; this.resX.value = this.renderer.domElement.width;
    return true;
  }

  render(now, dt) {
    this.time = now / 1000;
    for (const z of TINT_ZONES) {
      const d = this.tintDamp[z]; d.target = this.tintTarget[z];
      const v = this.reduced ? d.target : d.step(dt);
      if (Math.abs(v - this.tint[z]) > 1e-4) { this.tint[z] = v; this._applyTint(z); }
    }
    this.baseAlpha.value = clamp(1 - .92, .06, 1);
    for (const h of Object.values(this.hl)) {
      const k = this.reduced ? 1 : 1 - Math.exp(-dt / .16);
      h.amt += (h.target - h.amt) * k; if (Math.abs(h.target - h.amt) < .004) h.amt = h.target;
      h.mat.uniforms.uAmt.value = h.amt; h.mat.uniforms.uTime.value = this.time;
      const vis = h.amt > .004; for (const m of h.meshes) m.visible = vis;
    }
    this.renderer.render(this.scene, this.camera);
    // адаптивное качество: если кадр дольше ~45 мс, понижаем разрешение
    if (dt > .055 && dt < 1) this.slow++; else this.slow = Math.max(0, this.slow - 1);
    if (this.slow > 40 && this.pr > this.prMin) { this.pr = Math.max(this.prMin, this.pr * .88); this.slow = 0; this.resize(); }
  }

  /* Геометрия зоны в мировых координатах: центр, нормаль наружу, точка для метки, размер. */
  zoneInfo(zone) {
    const names = Array.isArray(zone) ? zone : ZONE_NODES[zone]; const src = names.map(n => this.parts[n]).filter(Boolean);
    const right = src.filter(m => { const b = new THREE.Box3().setFromObject(m); return (b.min.x + b.max.x) / 2 >= -.01; });
    const use = right.length ? right : src;
    const box = new THREE.Box3(), c = new THREE.Vector3(), nrm = new THREE.Vector3(), v = new THREE.Vector3(), n = new THREE.Vector3();
    let count = 0; const pts = [], nrms = [];
    use.forEach(m => {
      m.updateWorldMatrix(true, false);
      const p = m.geometry.attributes.position, nn = m.geometry.attributes.normal, nm = new THREE.Matrix3().getNormalMatrix(m.matrixWorld);
      const step = Math.max(1, Math.floor(p.count / 1500));
      for (let i = 0; i < p.count; i += step) {
        v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld); pts.push(v.clone()); box.expandByPoint(v);
        if (nn) { n.fromBufferAttribute(nn, i).applyMatrix3(nm).normalize(); nrms.push(n.clone()); nrm.add(n); }
        c.add(v); count++;
      }
    });
    c.divideScalar(Math.max(1, count)); nrm.normalize();
    let best = 0, bd = 1e9; pts.forEach((p, i) => { const d = p.distanceToSquared(c); if (d < bd) { bd = d; best = i; } });
    const anchor = pts[best].clone().addScaledVector(nrms[best] || nrm, .012);
    return { center: box.getCenter(new THREE.Vector3()), size: box.getSize(new THREE.Vector3()), normal: nrms[best] || nrm, anchor, avgNormal: nrm };
  }

  project(point, out = new THREE.Vector3()) {
    out.copy(point).project(this.camera);
    return { x: (out.x + 1) / 2 * this.W, y: (1 - out.y) / 2 * this.H, z: out.z };
  }
  facing(point, normal) {
    const v = new THREE.Vector3().subVectors(this.camera.position, point).normalize();
    return normal.dot(v);
  }
}

/* Перелёт камеры по дуге вокруг точки взгляда: радиус и направление интерполируются
   отдельно, поэтому камера не «срезает» через машину и горизонт остаётся ровным. */
export class CameraRig {
  constructor(camera) {
    this.camera = camera; this.pos = new THREE.Vector3(); this.look = new THREE.Vector3();
    this.a = null; this.b = null; this.t0 = 0; this.dur = 1; this.active = false;
  }
  set(pos, look) { this.pos.copy(pos); this.look.copy(look); this.active = false; this._apply(); }
  flyTo(pos, look, now, dur = 1300) {
    this.a = { pos: this.pos.clone(), look: this.look.clone() }; this.b = { pos: pos.clone(), look: look.clone() };
    this.t0 = now; this.dur = dur; this.active = true;
  }
  update(now) {
    if (!this.active) return false;
    const t = clamp((now - this.t0) / this.dur, 0, 1), e = t * t * t * (t * (t * 6 - 15) + 10);
    const oa = this.a.pos.clone().sub(this.a.look), ob = this.b.pos.clone().sub(this.b.look);
    const ra = oa.length(), rb = ob.length(), da = oa.clone().normalize(), db = ob.clone().normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(da, db), qi = new THREE.Quaternion().slerp(q, e);
    const dir = da.applyQuaternion(qi);
    this.look.lerpVectors(this.a.look, this.b.look, e);
    this.pos.copy(this.look).addScaledVector(dir, ra + (rb - ra) * e);
    if (t >= 1) this.active = false;
    this._apply(); return true;
  }
  _apply() { this.camera.position.copy(this.pos); this.camera.up.set(0, 1, 0); this.camera.lookAt(this.look); }
}
