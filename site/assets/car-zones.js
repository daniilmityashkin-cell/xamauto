/* Делит общую стеклянную сетку модели на зоны тонировки.
   В модели Toyota Camry 2020 все стёкла и рассеиватели фар — одна сетка,
   поэтому зону определяем по треугольнику: куда смотрит нормаль и где он
   находится вдоль машины (координаты в метрах, перед машины — +Z).
   Другая модель → поправьте GLASS_NODES и пороги в classify(). */
export const GLASS_NODES = ['Index_0_2_BD', 'Index_0_2_SS_BD'];
export const ZONE_IDS = ['front', 'rear', 'windshield', 'lights', 'other'];

export function classify(cx, cy, cz, nx) {
  const up = cy > 0.9;                       // выше линии подоконника
  const side = Math.abs(nx) > 0.55;          // смотрит вбок
  if (up && side) {
    if (cz > -0.29) return 'front';          // до средней стойки
    if (cz > -1.7) return 'rear';            // задние двери и форточки
    return 'other';                          // боковины фонарей
  }
  if (up) {
    if (cz > 0) return 'windshield';
    if (cz > -1.85) return 'rear';           // заднее стекло — тоже задняя полусфера
    return 'other';
  }
  if (cz > 1.0) return 'lights';             // рассеиватели фар
  return 'other';
}

/* Перекладывает индексы стеклянных сеток по зонам и назначает материалы.
   materialFor(zone) → материал. Работает в мировых координатах, поэтому
   вызывать до любых поворотов/сдвигов машины (root в начале координат). */
export function splitGlass(THREE, root, materialFor) {
  root.updateMatrixWorld(true);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), n = new THREE.Vector3();
  const found = [];
  root.traverse(o => {
    if (!o.isMesh || !GLASS_NODES.some(name => isUnder(o, name))) return;
    const g = o.geometry, pos = g.attributes.position;
    const idx = g.index ? g.index.array : Array.from({ length: pos.count }, (_, i) => i);
    const buckets = Object.fromEntries(ZONE_IDS.map(z => [z, []]));
    const m = o.matrixWorld;
    for (let t = 0; t < idx.length; t += 3) {
      a.fromBufferAttribute(pos, idx[t]).applyMatrix4(m);
      b.fromBufferAttribute(pos, idx[t + 1]).applyMatrix4(m);
      c.fromBufferAttribute(pos, idx[t + 2]).applyMatrix4(m);
      n.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a)).normalize();
      const z = classify((a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3, (a.z + b.z + c.z) / 3, n.x);
      buckets[z].push(idx[t], idx[t + 1], idx[t + 2]);
    }
    const out = [], mats = [];
    g.clearGroups();
    ZONE_IDS.forEach((z, k) => {
      if (!buckets[z].length) return;
      g.addGroup(out.length, buckets[z].length, mats.length);
      mats.push(materialFor(z, o.material));
      out.push(...buckets[z]);
    });
    g.setIndex(out);
    o.material = mats;
    found.push(o);
  });
  return found;
}

function isUnder(o, name) { for (let p = o; p; p = p.parent) if (p.name === name) return true; return false; }
