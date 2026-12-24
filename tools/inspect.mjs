// Prints the FBX hierarchy: node names, bounds, triangle counts, materials.
import fs from 'node:fs';
import * as THREE from 'three';

globalThis.window ??= globalThis;
globalThis.document ??= {
  createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(v) {}, style: {} }),
};
const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');

const file = process.argv[2];
const buf = fs.readFileSync(file);
const root = new FBXLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
root.updateMatrixWorld(true);
console.log('root scale', root.scale.toArray(), 'rot', root.rotation.toArray().slice(0, 3), 'anims', root.animations.length);

const f = (v) => v.toArray().map((n) => n.toFixed(2)).join(',');
let total = 0;
const mats = new Map();
(function walk(o, d) {
  let s = '  '.repeat(d) + `${o.type}:${o.name}`;
  if (o.isMesh) {
    const g = o.geometry;
    const tris = (g.index ? g.index.count : g.attributes.position.count) / 3;
    total += tris;
    const b = new THREE.Box3().setFromObject(o);
    const ms = Array.isArray(o.material) ? o.material : [o.material];
    ms.forEach((m) => mats.set(m.name, m));
    s += ` tris=${tris | 0} min=${f(b.min)} max=${f(b.max)} piv=${f(new THREE.Vector3().setFromMatrixPosition(o.matrixWorld))} mats=[${ms.map((m) => m.name).join('|')}] uv=${Object.keys(g.attributes).filter((k) => k.startsWith('uv')).length}`;
  } else s += ` piv=${f(new THREE.Vector3().setFromMatrixPosition(o.matrixWorld))}`;
  console.log(s);
  o.children.forEach((c) => walk(c, d + 1));
})(root, 0);
console.log('TOTAL TRIS', total | 0);
for (const [n, m] of mats)
  console.log('MAT', n, m.type, 'col', m.color?.getHexString(), 'emis', m.emissive?.getHexString(), 'op', m.opacity, 'map', m.map?.name, 'nrm', m.normalMap?.name);
