import { workerData } from 'node:worker_threads';
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
const { sets, jobs, cursor, rays } = workerData;
const MAX = 1.2; // metres: anything further away no longer darkens
const bvhs = {};
const bvh = (s) => (bvhs[s] ??= (() => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(sets[s].pos, 3)); g.setIndex(new THREE.BufferAttribute(sets[s].bvh.index, 1));
  return MeshBVH.deserialize(sets[s].bvh, g, { setIndex: false });
})());
// cosine-weighted Hammersley directions
const dirs = Array.from({ length: rays }, (_, i) => {
  let b = i, r = 0, f = 0.5; while (b) { r += f * (b & 1); b >>= 1; f /= 2; }
  const u = (i + 0.5) / rays, a = r * Math.PI * 2, s = Math.sqrt(u); return [Math.cos(a) * s, Math.sin(a) * s, Math.sqrt(1 - u)];
});
const ray = new THREE.Ray(), n = new THREE.Vector3(), t = new THREE.Vector3(), b = new THREE.Vector3(), t2 = new THREE.Vector3(), b2 = new THREE.Vector3(), seen = new Int32Array(7);
function trace(tree, owner) {
  let occ = 0; seen.fill(0);
  for (const d of dirs) {
    ray.direction.set(0, 0, 0).addScaledVector(t2, d[0]).addScaledVector(b2, d[1]).addScaledVector(n, d[2]);
    const h = tree.raycastFirst(ray, THREE.DoubleSide, 0, MAX);
    if (h) { occ += 1 - (h.distance / MAX) ** 1.5; if (owner) seen[owner[h.face.a]]++; }
  }
  return Math.round(255 * (1 - occ / rays));
}
for (;;) {
  const j = Atomics.add(cursor, 0, 1); if (j >= jobs.length) break;
  const { id, flat, pos, nor, ao, from, to } = jobs[j], all = bvh('all');
  for (let i = from; i < to; i++) {
    n.fromArray(nor, i * 3); if (n.lengthSq() < 0.5) continue;
    t.set(Math.abs(n.x) > 0.8 ? 0 : 1, Math.abs(n.x) > 0.8 ? 1 : 0, 0).cross(n).normalize(); b.crossVectors(n, t);
    const a = ((i * 0.61803398875) % 1) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    t2.copy(t).multiplyScalar(c).addScaledVector(b, s); b2.copy(b).multiplyScalar(c).addScaledVector(t, -s);
    ray.origin.fromArray(pos, i * 3).addScaledVector(n, 0.0012);
    const closed = trace(all, sets.all.owner);
    if (flat) { ao[i] = closed; continue; }
    let k = id, best = 0;
    if (id) { best = 1; } else for (let q = 1; q < 7; q++) if (seen[q] > best) { best = seen[q]; k = q; }
    ao[i * 4] = best ? trace(bvh(id), null) : closed; ao[i * 4 + 1] = closed; ao[i * 4 + 2] = k;
  }
}
