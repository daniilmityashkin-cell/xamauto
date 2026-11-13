// Готовит модель Camry для сайта: каждое стекло — отдельная сетка, зоны защитной
// оклейки — отдельные поверхности, вырезанные из реальных панелей кузова.
// Классификация по связным компонентам (панелям) модели, а не по координатным боксам.
import { NodeIO } from '@gltf-transform/core';
const io = new NodeIO();
const doc = await io.read(process.argv[2] || 'camry.glb');
const R = doc.getRoot(), buf = R.listBuffers()[0];
import { readFileSync } from 'node:fs';
// номерной знак автора модели → нейтральная пустая табличка
for (const t of R.listTextures()) if (/nomer/i.test(t.getURI() || t.getName() || '')) { t.setImage(new Uint8Array(readFileSync(new URL('./plate.png', import.meta.url)))).setMimeType('image/png'); console.log('plate replaced'); }
const S = 0.1; // масштаб узла Index_Out → метры

function components(prim) {
  const pos = prim.getAttribute('POSITION').getArray(), idx = prim.getIndices().getArray();
  const nV = pos.length / 3, key = new Map(), weld = new Int32Array(nV);
  for (let i = 0; i < nV; i++) { const k = `${Math.round(pos[3*i]*1000)},${Math.round(pos[3*i+1]*1000)},${Math.round(pos[3*i+2]*1000)}`; if (!key.has(k)) key.set(k, key.size); weld[i] = key.get(k); }
  const par = new Int32Array(key.size).map((_, i) => i); const f = x => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; };
  for (let t = 0; t < idx.length; t += 3) { const a = f(weld[idx[t]]); par[f(weld[idx[t+1]])] = a; par[f(weld[idx[t+2]])] = a; }
  const comps = new Map();
  for (let t = 0; t < idx.length; t += 3) {
    const r = f(weld[idx[t]]); let c = comps.get(r);
    if (!c) comps.set(r, c = { tris: [], min: [1e9,1e9,1e9], max: [-1e9,-1e9,-1e9] });
    c.tris.push(t);
    for (let k = 0; k < 3; k++) { const v = idx[t+k]; for (let a = 0; a < 3; a++) { const x = pos[3*v+a]*S; if (x < c.min[a]) c.min[a] = x; if (x > c.max[a]) c.max[a] = x; } }
  }
  return { pos, idx, list: [...comps.values()].map(c => ({ ...c, n: c.tris.length, cx: (c.min[0]+c.max[0])/2, cy: (c.min[1]+c.max[1])/2, cz: (c.min[2]+c.max[2])/2, sx: c.max[0]-c.min[0], sy: c.max[1]-c.min[1], sz: c.max[2]-c.min[2] })) };
}
const side = c => c.cx > 0 ? 'R' : 'L';
const near = (a, b, e = .03) => Math.abs(a - b) < e;

const nodes = Object.fromEntries(R.listNodes().map(n => [n.getName(), n]));
const parent = nodes['Index_Out'];
const glassPrim = nodes['Index_0_2_BD'].getMesh().listPrimitives()[0];
const paintPrim = nodes['Index_0_1_BD'] && nodes['Paint_Color_BD'].getMesh().listPrimitives()[0];

// --- новая сетка из списка треугольников: только нужные вершины, свой компактный буфер ---
function makeMesh(name, src, triStarts, material) {
  if (!triStarts.length) { console.log('EMPTY', name); return null; }
  const idx = src.getIndices().getArray(), remap = new Map(), order = [], out = [];
  for (const t of triStarts) for (let k = 0; k < 3; k++) { const v = idx[t+k]; let n = remap.get(v); if (n === undefined) { n = order.length; remap.set(v, n); order.push(v); } out.push(n); }
  const prim = doc.createPrimitive().setMaterial(material || src.getMaterial()).setMode(src.getMode());
  for (const sem of src.listSemantics()) {
    const a = src.getAttribute(sem), size = a.getElementSize(), arr = a.getArray(), dst = new arr.constructor(order.length * size);
    order.forEach((v, i) => { for (let c = 0; c < size; c++) dst[i*size + c] = arr[v*size + c]; });
    prim.setAttribute(sem, doc.createAccessor().setType(a.getType()).setArray(dst).setNormalized(a.getNormalized()).setBuffer(buf));
  }
  prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(out)).setBuffer(buf));
  const node = doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim));
  parent.addChild(node);
  return node;
}
// --- обрезка треугольников осевыми плоскостями (точный прямой край зоны) ---
// planes: [{ a: 0|1|2 (x|y|z), min, max }] в метрах
function clipMesh(name, src, triStarts, planes, material) {
  const P = src.getAttribute('POSITION').getArray(), N = src.getAttribute('NORMAL')?.getArray(), idx = src.getIndices().getArray();
  const pos = [], nrm = [], out = [];
  const push = (p, n) => { pos.push(...p); nrm.push(...n); return pos.length / 3 - 1; };
  const lerp = (a, b, t) => ({ p: a.p.map((x, j) => x + (b.p[j] - x) * t), n: a.n.map((x, j) => x + (b.n[j] - x) * t) });
  for (const t of triStarts) {
    let poly = [0, 1, 2].map(k => { const v = idx[t + k]; return { p: [P[3*v], P[3*v+1], P[3*v+2]], n: N ? [N[3*v], N[3*v+1], N[3*v+2]] : [0, 1, 0] }; });
    for (const pl of planes) for (const side of ['min', 'max']) {
      if (pl[side] === undefined) continue;
      const L = pl[side] / S, sign = side === 'min' ? 1 : -1, res = [];
      const keep = v => sign * (v - L) >= 0;
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length], ia = keep(a.p[pl.a]), ib = keep(b.p[pl.a]);
        if (ia) res.push(a);
        if (ia !== ib) res.push(lerp(a, b, (L - a.p[pl.a]) / (b.p[pl.a] - a.p[pl.a])));
      }
      poly = res; if (poly.length < 3) break;
    }
    if (poly.length < 3) continue;
    const ids = poly.map(v => push(v.p, v.n));
    for (let i = 1; i < ids.length - 1; i++) out.push(ids[0], ids[i], ids[i + 1]);
  }
  if (!out.length) { console.log('EMPTY', name); return null; }
  const prim = doc.createPrimitive().setMaterial(material || src.getMaterial())
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buf))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(nrm)).setBuffer(buf))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(out)).setBuffer(buf));
  const node = doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim));
  parent.addChild(node);
  return node;
}

// ================= СТЁКЛА =================
const G = components(glassPrim);
const glassParts = { glass_windshield: [], glass_back: [], glass_front_L: [], glass_front_R: [], glass_rear_L: [], glass_rear_R: [], glass_head_L: [], glass_head_R: [], glass_other: [] };
for (const c of G.list) {
  let k = 'glass_other';
  if (c.sx > 1.2 && c.cz > 0 && c.cy > 1.0) k = 'glass_windshield';
  else if (c.sx > 1.0 && c.cz < -1.0 && c.cy > 1.0) k = 'glass_back';
  else if (c.cy > 1.0 && c.sx < .3 && c.cz > -.3) k = 'glass_front_' + side(c);
  else if (c.cy > 1.0 && c.sx < .3 && c.cz < -.25 && c.cz > -1.4) k = 'glass_rear_' + side(c);   // задние двери + форточки
  else if (c.cz > 1.6 && c.cy < .9) k = 'glass_head_' + side(c);
  glassParts[k].push(...c.tris);
}
for (const [name, tris] of Object.entries(glassParts)) { makeMesh(name, glassPrim, tris); console.log(name, tris.length); }
nodes['Index_0_2_BD'].setMesh(null);

// ================= ЗОНЫ ОКЛЕЙКИ =================
const P = components(paintPrim);
const L = P.list;
const pick = (fn) => L.filter(fn);
const hood = pick(c => near(c.cz, 1.72, .15) && c.sx > 1.3 && c.cy > .8);
const bumper = pick(c => c.cz > 1.9 && c.sx > 1.0 && c.cy < .85);                      // бампер, губа, верхняя накладка
const mirrors = pick(c => Math.abs(c.cx) > .85 && c.cy > .95 && near(c.cz, .73, .12) && c.sy < .2);
const fenders = pick(c => Math.abs(c.cx) > .75 && near(c.cz, 1.48, .2) && c.sz > .8 && c.sx < .3);
const roof = pick(c => c.cy > 1.35 && c.sz > 1.4);
const sides = pick(c => c.sz > 3 && c.sx < .5);                                       // боковины со стойками
const sills = pick(c => c.cy < .4 && c.sz > 1.8 && c.sx < .1);
const doors = pick(c => c.sx < .25 && c.sy > .6 && c.sz > .9 && c.sz < 1.4);
const handles = pick(c => c.sx < .08 && c.sy < .08 && c.sz > .2 && c.sz < .3 && c.cy > .8);
const flat = arr => arr.flatMap(c => c.tris);
const report = (n, a) => console.log(n, a.length, 'comps', a.map(c => `${c.n}@(${c.cx.toFixed(2)},${c.cy.toFixed(2)},${c.cz.toFixed(2)})`).join(' '));
report('hood', hood); report('bumper', bumper); report('mirrors', mirrors); report('fenders', fenders); report('roof', roof); report('sides', sides); report('sills', sills); report('doors', doors); report('handles', handles);

// стойки: часть боковины выше линии окон между лобовым и передним стеклом
const triX = (t, pos, idx) => (pos[3*idx[t]] + pos[3*idx[t+1]] + pos[3*idx[t+2]]) * S / 3;
const bySide = (tris, pos, idx) => ({ L: tris.filter(t => triX(t, pos, idx) < 0), R: tris.filter(t => triX(t, pos, idx) >= 0) });
const tri = (t, pos, idx) => { let x = 0, y = 0, z = 0; for (let k = 0; k < 3; k++) { const v = idx[t+k]; x += pos[3*v]; y += pos[3*v+1]; z += pos[3*v+2]; } return [x*S/3, y*S/3, z*S/3]; };
const pillars = flat(sides).filter(t => { const [x, y, z] = tri(t, P.pos, P.idx); return y > .97 && y < 1.41 && z > .15 && z < 1.12; });
// под ручками: сами ниши/ручки (отдельные панели модели)
const handleTris = flat(handles);
// зона погрузки: верхняя часть заднего бампера под крышкой багажника (прямой срез по y = 0,62 м и по бокам x = ±0,8 м)
const rearBumper = L.filter(c => c.cz < -2.0 && c.sx > 1.6 && c.cy < .7 && c.n > 2000)[0];
console.log('rear bumper comp', rearBumper ? rearBumper.n : 'NOT FOUND');
const roofFront = roof[0] ? roof[0].max[2] : 0.39;
const sideMesh = (name, tris) => { const { L, R } = bySide(tris, P.pos, P.idx); makeMesh(name + '_L', paintPrim, L); makeMesh(name + '_R', paintPrim, R); };
makeMesh('zone_hood', paintPrim, flat(hood));
makeMesh('zone_bumper', paintPrim, flat(bumper));
sideMesh('zone_mirrors', flat(mirrors));
sideMesh('zone_fenders', flat(fenders));
clipMesh('zone_roof', paintPrim, flat(roof), [{ a: 2, min: roofFront - .3 }]);
sideMesh('zone_pillars', pillars);
sideMesh('zone_handles', handleTris);
sideMesh('zone_sills', flat(sills));
clipMesh('zone_loading', paintPrim, rearBumper ? rearBumper.tris : [], [{ a: 1, min: .62 }, { a: 0, min: -.8, max: .8 }]);
console.log('pillars', pillars.length, 'handleTris', handleTris.length, 'roofFront', roofFront.toFixed(2));


// ================= САЛОН =================
// Салон (сиденья, торпедо, обшивка) - отдельная деталь, чтобы его можно было подсветить
// и показывать сквозь светлую плёнку. Из исходной сетки эти треугольники убираем.
{
  const base = nodes['Index_0_1_BD'].getMesh().listPrimitives()[0];
  const Bc = components(base);
  const inCabin = c => c.min[0] > -.86 && c.max[0] < .86 && c.min[1] > .38 && c.max[1] < 1.47 && c.min[2] > -2.05 && c.max[2] < 1.2;
  const cabin = Bc.list.filter(inCabin), rest = Bc.list.filter(c => !inCabin(c));
  makeMesh('interior', base, cabin.flatMap(c => c.tris));
  const idxArr = base.getIndices().getArray(), out = [];
  for (const t of rest.flatMap(c => c.tris)) out.push(idxArr[t], idxArr[t+1], idxArr[t+2]);
  base.getIndices().setArray(new Uint32Array(out));
  console.log('interior comps', cabin.length, 'tris', cabin.reduce((a, c) => a + c.n, 0));
}
await io.write(process.argv[3] || 'camry-zones.glb', doc);
