// Volvo S90.fbx -> public/models/s90.glb
//   * bakes everything to metres, +Z = front, +X = car's left, ground at y = 0
//   * splits mirrored parts left/right and groups meshes into movable parts (doors, boot, wheels ...)
//   * simplifies to a sub-millimetre error, bakes per-vertex ambient occlusion, meshopt-compresses
// usage: node --max-old-space-size=8000 tools/convert-model.mjs <file.fbx> [out.glb]
import fs from 'node:fs';
import path from 'node:path';
import v8 from 'node:v8';
import { createHash } from 'node:crypto';
import os from 'node:os';
import { Worker } from 'node:worker_threads';
import sharp from 'sharp';
import * as THREE from 'three';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { MeshBVH } from 'three-mesh-bvh';
import { buildExtras } from './extras.mjs';

globalThis.window ??= globalThis;
globalThis.document ??= { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(v) {}, style: {} }) };
const warn = console.warn; console.warn = () => {};
const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
await MeshoptSimplifier.ready; await MeshoptEncoder.ready;
const t0 = Date.now(); const log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', ...a);

const GROUND = 0.0223; // lowest point of the tyres in the source, in metres

// ---------- which part / material does each source mesh belong to ----------
const INTERIOR = new Set(['Shell', 'Front Seat', 'Rear Seats', 'Dashboard', 'CenterConsole', 'Steeringwheel', 'DoorPanelFront', 'DoorPanelRear', 'crystal', 'gauge', 'gaugeGlass', 'infotainment', 'pedals', 'bootCarpet']);
const NO_OCCLUDE = /^(glass|glassRoof|gaugeGlass|lens|tail(Lamp|Diff|Glass|Mask)|turn|drl|reverse|crystal|headLens|fogLens)/;
const wheelOf = (n) => n.match(/_(FL|FR|RL|RR)$/)?.[1].toLowerCase();

function classify(mesh, mat, c /* triangle-component bounds */, side) {
  const n = mesh.name; let part = 'body', key = mat;
  if (/^(Door_Front|Door_Front_Handle|Plane057|MIrror|MIrrorTurnSignal_Glass|MirrorTurnsignal_Reflector)$/.test(n)) part = 'door_f' + side;
  else if (/^(Door_Rear|Door_Rear_Handle|Plane027)$/.test(n)) part = 'door_r' + side;
  else if (n === 'FrontDoorGlass_') part = 'window_f' + side;
  else if (n === 'RearDoorGlass_') part = 'window_r' + side;
  else if (/^(Trunk|Lettering_Rear|Lettering_Rear_2)$/.test(n) || /trunk_?taillight/i.test(n)) part = 'trunk';
  else if (n === 'Taillight_glass' && Math.max(Math.abs(c.min.x), Math.abs(c.max.x)) < 0.63) part = 'trunk';
  else if (n === 'Hood') part = 'hood';
  else if (n === 'SunRoof') part = 'sunroof';
  else if (n === 'WindsheildWiper_Left') part = 'wiper_l';
  else if (n === 'WindsheildWiper_Right') part = 'wiper_r';
  else if (/^SteeringWheel/.test(n)) part = 'steering';
  else if (/^Caliper_/.test(n)) part = 'caliper_' + wheelOf(n);
  else if (/^(Rim|Tire|Brake_Disc|Wheelhub)/.test(n)) part = 'wheel_' + wheelOf(n);

  const S = side.toUpperCase();
  if (mat === 'Glass') {
    key = n === 'MIrror' ? 'mirror' : n === 'SpeedoGlass' ? 'gaugeGlass' : n === 'SunRoof' ? 'glassRoof'
      : n === 'Taillight_glass' ? 'lensClear' : n === 'MIrrorTurnSignal_Glass' ? 'turnLens' + S : n === 'FrontCamera' ? 'lensClear' : 'glass';
  } else if (n === 'GasBrake_Pedal') key = 'pedals';
  else if (n === 'SpeedoScreen') key = 'gauge';
  else if (n === 'InfoTainment_Screen') key = 'infotainment';
  else if (mat === 'GlassRunninglight') key = 'drl';
  else if (n === 'Reflector_Runninglight') key = 'drlReflector';
  else if (mat === 'Glass headlights') key = n === 'Foglight_Glass' ? 'fogLens' : 'headLens';
  else if (n === 'Emitters_Headlight') key = 'headEmitter';
  else if (n === 'Reflector_Headlight_1') key = 'lowBeam1';
  else if (n === 'Reflector_Headlight_2') key = 'lowBeam2';
  else if (n === 'Reflector_Highbeam') key = 'highBeam';
  else if (n === 'Foglight_Reflector') key = mat === 'Chrome' ? 'fogReflector' : 'fogBulb';
  else if (n === 'MainReflectors_Taillight') key = c.min.y > 0.81 - GROUND ? 'tailLampUpper' : 'tailLamp';
  else if (n === 'Reflector_TrunkTaillight') key = 'tailLampTrunk';
  else if (n === 'Diffusers_Taillight') key = c.min.y > 0.81 - GROUND ? 'tailDiffUpper' : 'tailDiff';
  else if (n === 'Diffuser_TrunkTaillight') key = 'tailDiffTrunk';
  else if (mat === 'Glass Taillight') key = 'tailGlass';
  else if (mat === 'Turn signal(taillight)' || mat === 'turnsignal') key = 'turn' + S;
  else if (n === 'MirrorTurnsignal_Reflector') key = 'turn' + S;
  else if (n === 'Reflector_Turnsignal') key = 'turnReflector' + S;
  else if (n === 'Diffuser_ReverseLight') key = 'reverse';
  return { part, key };
}
const PER_COMPONENT = new Set(['Taillight_glass', 'MainReflectors_Taillight', 'Diffusers_Taillight']);

// maximum surface deviation in metres
function errorFor(part, key) {
  if (part.startsWith('wheel')) return key === 'Rims.001' ? 0.0004 : 0.0005;
  if (key === 'Car Paint' || /^glass/.test(key)) return 0;
  if (/Front Seat|Rear Seats/.test(key)) return 0.0005;
  if (INTERIOR.has(key)) return 0.0003;
  return 0.0002;
}

// ---------- load + split (cached until the FBX or this script changes) ----------
const st = fs.statSync(process.argv[2]);
const cacheKey = createHash('sha1').update(fs.readFileSync(new URL(import.meta.url))).update(`${st.size}:${st.mtimeMs}`).digest('hex').slice(0, 16);
const cacheFile = `node_modules/.cache/s90/${cacheKey}.bin`;
const prims = [];
if (fs.existsSync(cacheFile)) { prims.push(...v8.deserialize(fs.readFileSync(cacheFile))); log('reused simplified source geometry'); }
else { prims.push(...simplify(await loadSource())); fs.mkdirSync(path.dirname(cacheFile), { recursive: true }); fs.writeFileSync(cacheFile, v8.serialize(prims)); }

async function loadSource() {
const buf = fs.readFileSync(process.argv[2]);
const root = new FBXLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '');
root.updateMatrixWorld(true);
log('parsed');

const buckets = new Map(), push = pusher(buckets); // part|key -> {pos,nor,uv}
const toM = new THREE.Matrix4().makeScale(0.01, 0.01, 0.01).premultiply(new THREE.Matrix4().makeTranslation(0, -GROUND, 0));
let srcTris = 0;
root.traverse((o) => {
  if (!o.isMesh) return;
  const g = o.geometry, P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
  const M = toM.clone().multiply(o.matrixWorld), NM = new THREE.Matrix3().getNormalMatrix(M), flip = M.determinant() < 0;
  const n = P.count, p = new Float32Array(n * 3), nn = new Float32Array(n * 3), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(P, i).applyMatrix4(M).toArray(p, i * 3);
    v.fromBufferAttribute(N, i).applyMatrix3(NM).normalize().toArray(nn, i * 3);
  }
  const comp = PER_COMPONENT.has(o.name) ? components(p) : null;
  const mats = Array.isArray(o.material) ? o.material : [o.material];
  const groups = g.groups.length ? g.groups : [{ start: 0, count: n, materialIndex: 0 }];
  const cache = new Map();
  for (const gr of groups) {
    const mat = mats[gr.materialIndex]?.name ?? mats[0].name;
    for (let i = gr.start; i < gr.start + gr.count; i += 3) {
      const side = p[i * 3] + p[i * 3 + 3] + p[i * 3 + 6] >= 0 ? 'l' : 'r';
      const cid = comp ? comp.id[i / 3] : 0, ck = mat + side + cid;
      let b = cache.get(ck);
      if (!b) { const { part, key } = classify(o, mat, comp?.box[cid], side); cache.set(ck, (b = push(part, key))); }
      for (const j of flip ? [i, i + 2, i + 1] : [i, i + 1, i + 2]) {
        b.pos.push(p[j * 3], p[j * 3 + 1], p[j * 3 + 2]); b.nor.push(nn[j * 3], nn[j * 3 + 1], nn[j * 3 + 2]);
        b.uv.push(U ? U.getX(j) : 0, U ? 1 - U.getY(j) : 0); // glTF has v pointing down
      }
      srcTris++;
    }
  }
});
log('split into', buckets.size, 'primitives,', srcTris, 'triangles');
return buckets;
}
function pusher(buckets) { return (part, key) => { const id = part + '|' + key; let b = buckets.get(id); if (!b) buckets.set(id, (b = { part, key, pos: [], nor: [], uv: [] })); return b; }; }
function components(p) {
  const n = p.length / 3, map = new Map(), id = new Int32Array(n), par = [];
  for (let i = 0; i < n; i++) { const k = Math.round(p[i * 3] * 2e4) + ',' + Math.round(p[i * 3 + 1] * 2e4) + ',' + Math.round(p[i * 3 + 2] * 2e4); let q = map.get(k); if (q === undefined) { q = par.length; par.push(q); map.set(k, q); } id[i] = q; }
  const find = (i) => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
  for (let i = 0; i < n; i += 3) { const a = find(id[i]); par[find(id[i + 1])] = a; par[find(id[i + 2])] = a; }
  const box = {}, tri = new Int32Array(n / 3);
  for (let i = 0; i < n; i++) { const c = find(id[i]); tri[(i / 3) | 0] = c; (box[c] ??= new THREE.Box3()).expandByPoint(new THREE.Vector3(p[i * 3], p[i * 3 + 1], p[i * 3 + 2])); }
  return { id: tri, box };
}
// ---------- weld + simplify ----------
function simplify(buckets) {
const prims = [];
for (const b of buckets.values()) {
  const n = b.pos.length / 3, map = new Map(), idx = new Uint32Array(n), P = [], N = [], T = [];
  const textured = !/Car Paint|rubber|^Plastic$|glass$|Metal Black|engine|bootMetal/.test(b.key);
  for (let i = 0; i < n; i++) {
    const a = i * 3, k = `${Math.round(b.pos[a] * 5e4)},${Math.round(b.pos[a + 1] * 5e4)},${Math.round(b.pos[a + 2] * 5e4)},${Math.round(b.nor[a] * 60)},${Math.round(b.nor[a + 1] * 60)},${Math.round(b.nor[a + 2] * 60)}` + (textured ? `,${Math.round(b.uv[i * 2] * 8192)},${Math.round(b.uv[i * 2 + 1] * 8192)}` : '');
    let q = map.get(k);
    if (q === undefined) { q = P.length / 3; map.set(k, q); P.push(b.pos[a], b.pos[a + 1], b.pos[a + 2]); N.push(b.nor[a], b.nor[a + 1], b.nor[a + 2]); T.push(b.uv[i * 2], b.uv[i * 2 + 1]); }
    idx[i] = q;
  }
  b.pos = b.nor = b.uv = null;
  let index = idx, pos = new Float32Array(P), nor = new Float32Array(N), uv = new Float32Array(T);
  const err = errorFor(b.part, b.key);
  if (err) {
    const rel = err / MeshoptSimplifier.getScale(pos, 3), nv = pos.length / 3, attr = new Float32Array(nv * 5);
    for (let i = 0; i < nv; i++) { attr.set(nor.subarray(i * 3, i * 3 + 3), i * 5); attr[i * 5 + 3] = uv[i * 2]; attr[i * 5 + 4] = uv[i * 2 + 1]; }
    const wn = rel / 0.35, wt = textured ? rel / 0.004 : 0;
    [index] = MeshoptSimplifier.simplifyWithAttributes(index, pos, 3, attr, 5, [wn, wn, wn, wt, wt], null, 0, rel, ['Prune']);
  }
  const [remap, count] = MeshoptEncoder.reorderMesh(index = new Uint32Array(index), true, true);
  const take = (src, k) => { const out = new Float32Array(count * k); for (let i = 0; i < remap.length; i++) if (remap[i] !== 0xffffffff) for (let c = 0; c < k; c++) out[remap[i] * k + c] = src[i * k + c]; return out; };
  if (index.length) prims.push({ part: b.part, key: b.key, before: n / 3, index, pos: take(pos, 3), nor: take(nor, 3), uv: take(uv, 2) });
}
return prims;
}

// ---------- parts the source does not have ----------
const probe = (part) => { // height of the first surface above y = 0.55 at (x, z)
  const m = prims.filter((p) => p.part === part && p.key === 'Car Paint').map((p) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p.pos, 3)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(p.index), 1)); return new MeshBVH(g); });
  return (x, z) => { let y = Infinity; for (const t of m) { const h = t.raycastFirst(new THREE.Ray(new THREE.Vector3(x, 0.55, z), new THREE.Vector3(0, 1, 0)), THREE.DoubleSide); if (h) y = Math.min(y, h.point.y); } return y; };
};
{
  const buckets = new Map(), push = pusher(buckets);
  for (const e of buildExtras(probe)) {
    const g = e.geometry.index ? e.geometry.toNonIndexed() : e.geometry, b = push(e.part, e.key);
    for (const x of g.attributes.position.array) b.pos.push(x);
    for (const x of g.attributes.normal.array) b.nor.push(x);
    for (const x of g.attributes.uv.array) b.uv.push(x);
  }
  prims.push(...simplify(buckets));
}
const tris = prims.reduce((s, p) => s + p.index.length / 3, 0), verts = prims.reduce((s, p) => s + p.pos.length / 3, 0);
log('simplified to', tris, 'triangles,', verts, 'vertices');

// ---------- ambient occlusion ----------
// Each vertex stores occlusion with everything closed (G), with its nearest closure open (R) and which closure
// that is (B). The shader blends between them, so shut lines stay dark until the panel moves.
const CLOSURES = ['door_fl', 'door_fr', 'door_rl', 'door_rr', 'trunk', 'hood'];
const idOf = (p) => CLOSURES.indexOf(p.part) + 1;
const occluders = prims.filter((p) => !NO_OCCLUDE.test(p.key) && !/^(window|sunroof)/.test(p.part));
const makeSet = (list) => {
  let nv = 0, ni = 0; list.forEach((p) => { nv += p.pos.length; ni += p.index.length; });
  const pos = new Float32Array(new SharedArrayBuffer((nv + 12) * 4)), index = new Uint32Array(new SharedArrayBuffer((ni + 6) * 4)), owner = new Uint8Array(new SharedArrayBuffer(nv / 3 + 4));
  let vo = 0, io = 0;
  for (const p of list) { pos.set(p.pos, vo); owner.fill(idOf(p), vo / 3, (vo + p.pos.length) / 3); for (let i = 0; i < p.index.length; i++) index[io + i] = p.index[i] + vo / 3; vo += p.pos.length; io += p.index.length; }
  pos.set([-1.1, 0, -2.6, 1.1, 0, -2.6, 1.1, 0, 2.6, -1.1, 0, 2.6], vo); const q = vo / 3; index.set([q, q + 2, q + 1, q, q + 3, q + 2], io); // ground under the car
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(new THREE.BufferAttribute(index, 1));
  const bvh = MeshBVH.serialize(new MeshBVH(g, { maxLeafTris: 6, useSharedArrayBuffer: true }), { cloneBuffers: false }); // built once, shared by every worker
  return { pos, owner, bvh };
};
const sets = { all: makeSet(occluders), 0: makeSet(occluders.filter((p) => !idOf(p))) };
CLOSURES.forEach((c, i) => (sets[i + 1] = makeSet(occluders.filter((p) => p.part === c))));
const RAYS = +(process.env.AO_RAYS ?? 40);
const jobs = [];
for (const p of prims) {
  const nv = p.pos.length / 3; p.ao = new Uint8Array(new SharedArrayBuffer(nv * 4)); for (let i = 0; i < nv; i++) p.ao.set([255, 255, 0, 255], i * 4);
  if (/^(window|sunroof|wiper)/.test(p.part) || NO_OCCLUDE.test(p.key)) continue;
  const share = (a) => { const o = new Float32Array(new SharedArrayBuffer(a.byteLength)); o.set(a); return o; };
  const pos = share(p.pos), nor = share(p.nor);
  for (let i = 0; i < nv; i += 4000) jobs.push({ id: idOf(p), pos, nor, ao: p.ao, from: i, to: Math.min(nv, i + 4000) });
}
// soft contact shadow for the showroom floor (3.6 x 6.8 m), saved as an image
const FW = 180, FH = 340, floorAO = new Uint8Array(new SharedArrayBuffer(FW * FH));
{
  const pos = new Float32Array(new SharedArrayBuffer(FW * FH * 12)), nor = new Float32Array(new SharedArrayBuffer(FW * FH * 12));
  for (let r = 0; r < FH; r++) for (let c = 0; c < FW; c++) { const i = (r * FW + c) * 3; pos[i] = ((c + 0.5) / FW - 0.5) * 3.6; pos[i + 1] = 0.002; pos[i + 2] = (0.5 - (r + 0.5) / FH) * 6.8; nor[i + 1] = 1; }
  for (let i = 0; i < FW * FH; i += 6000) jobs.push({ flat: true, pos, nor, ao: floorAO, from: i, to: Math.min(FW * FH, i + 6000) });
}
const cursor = new Int32Array(new SharedArrayBuffer(4));
const nW = Math.max(2, Math.min(8, os.cpus().length - 4));
await Promise.all(Array.from({ length: nW }, () => new Promise((res, rej) => {
  const w = new Worker(new URL('./ao-worker.mjs', import.meta.url), { workerData: { sets, jobs, cursor, rays: RAYS } });
  w.on('error', rej); w.on('exit', (c) => (c ? rej(new Error('worker exit ' + c)) : res()));
})));
log('ambient occlusion baked,', RAYS, 'rays,', nW, 'workers');

const texDir = path.join(path.dirname(process.argv[3] ?? 'public/models/s90.glb'), '../textures');
fs.mkdirSync(texDir, { recursive: true });
await sharp(Buffer.from(floorAO), { raw: { width: FW, height: FH, channels: 1 } }).blur(1.1).png().toFile(path.join(texDir, 'floor_ao.png'));

// ---------- write ----------
const doc = new Document(), buffer = doc.createBuffer(), scene = doc.createScene('S90');
const mats = new Map();
for (const p of prims) {
  if (!mats.has(p.key)) mats.set(p.key, doc.createMaterial(p.key));
  const ao = new Uint8Array(p.ao);
  const acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buffer);
  const prim = doc.createPrimitive().setMaterial(mats.get(p.key)).setIndices(acc('SCALAR', p.pos.length / 3 < 65535 ? new Uint16Array(p.index) : p.index))
    .setAttribute('POSITION', acc('VEC3', p.pos)).setAttribute('NORMAL', acc('VEC3', p.nor)).setAttribute('TEXCOORD_0', acc('VEC2', p.uv))
    .setAttribute('COLOR_0', acc('VEC4', ao).setNormalized(true));
  const name = `${p.part}|${p.key}`;
  scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)).setExtras({ part: p.part, key: p.key, interior: INTERIOR.has(p.key) }));
}
await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 16, quantizeNormal: 10, quantizeTexcoord: 14 }));
const out = process.argv[3] ?? 'public/models/s90.glb';
fs.mkdirSync(path.dirname(out), { recursive: true });
await new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder }).write(out, doc);
log('wrote', out, (fs.statSync(out).size / 1e6).toFixed(1) + ' MB');
const table = prims.map((p) => ({ n: p.part + '|' + p.key, b: p.before, a: p.index.length / 3 })).sort((a, b) => b.a - a.a);
console.log(table.slice(0, 30).map((t) => `${t.n}: ${t.b} -> ${t.a}`).join('\n'));
console.log('parts:', [...new Set(prims.map((p) => p.part))].join(' '));
