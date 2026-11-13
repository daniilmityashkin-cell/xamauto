import { NodeIO } from '@gltf-transform/core';
import { EXTTextureWebP, EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { readFileSync } from 'node:fs';
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions([EXTTextureWebP, EXTMeshoptCompression, KHRMeshQuantization]).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(process.argv[2]);
let n = 0;
for (const mat of doc.getRoot().listMaterials()) {
  if (mat.getName() !== 'metal_white') continue;
  const t = mat.getBaseColorTexture(); if (!t) continue;
  t.setImage(new Uint8Array(readFileSync(new URL('./plate.png', import.meta.url)))).setMimeType('image/png'); n++;
}
console.log('plate textures replaced:', n);
await io.write(process.argv[3], doc);
