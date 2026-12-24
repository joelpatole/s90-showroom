// The source model has no engine bay contents and no boot trim, so both are modelled here.
// Heights are given in the source's coordinates; G moves them onto the ground plane.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
const G = 0.0223;

export function buildExtras(probe) {
  const out = [];
  const add = (key, g, part = 'body') => { g = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); g.translate(0, -G, 0); out.push({ part, key, geometry: g }); };
  const box = (key, w, h, d, x, y, z, r = 0.015, ry = 0, rx = 0) => add(key, new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.01, h / 2.01, d / 2.01)).rotateX(rx).rotateY(ry).translate(x, y, z));
  const cyl = (key, r, h, x, y, z, { rx = 0, rz = 0, r2 = r, seg = 28 } = {}) => add(key, new THREE.CylinderGeometry(r2, r, h, seg).rotateX(rx).rotateZ(rz).translate(x, y, z));
  const tube = (key, r, pts, seg = 40) => add(key, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), seg, r, 12));
  // surface through rows of points; `flip` turns it to face the other way
  const sheet = (key, rows, flip = false) => {
    const pos = [], uv = [], idx = [], n = rows[0].length;
    rows.forEach((r, j) => r.forEach((p, i) => { pos.push(...p); uv.push(i / (n - 1), j / (rows.length - 1)); }));
    for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < n - 1; i++) { const a = j * n + i, b = a + 1, c = a + n, d = c + 1; idx.push(...(flip ? [a, c, b, b, c, d] : [a, b, c, b, d, c])); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); add(key, g);
  };
  const grid = (key, x0, x1, nx, f, rows, flip) => sheet(key, rows.map((r) => Array.from({ length: nx + 1 }, (_, i) => f(x0 + ((x1 - x0) * i) / nx, r))), flip);

  // ---------- engine bay ----------
  // firewall, both faces, so neither the cabin nor the bay sees through
  for (const [z, flip] of [[1.2, false], [1.192, true]]) grid('engineBlack', -0.8, 0.8, 16, (x, y) => [x * (y > 1 ? 0.8 : y > 0.85 ? 0.86 : 1), y, z + (y > 1 ? -0.05 : y > 0.8 ? 0.02 : 0)], [0.2, 0.4, 0.6, 0.8, 0.9, 0.97, 1.012], flip);
  box('engineBlack', 1.16, 0.09, 0.1, 0, 0.9, 1.24, 0.03);                                    // cowl drain
  for (const s of [1, -1]) {
    grid('engineBlack', 0.56, 0.83, 6, (x, z) => [Math.min(x, 0.83 - Math.max(0, z - 1.75) * 0.35) * s, 0.785, z], [1.2, 1.4, 1.6, 1.8, 1.95, 2.02], s > 0); // inner wing
    box('engineBlack', 0.03, 0.42, 0.95, 0.575 * s, 0.59, 1.66, 0.012);
    cyl('engineBlack', 0.092, 0.05, 0.62 * s, 0.81, 1.55); cyl('engineMetal', 0.06, 0.02, 0.62 * s, 0.842, 1.55); cyl('engineBlack', 0.026, 0.03, 0.62 * s, 0.858, 1.55);
    for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2 + 0.4; cyl('engineMetal', 0.009, 0.022, 0.62 * s + Math.cos(a) * 0.075, 0.842, 1.55 + Math.sin(a) * 0.075, { seg: 6 }); }
  }
  tube('engineMetal', 0.0125, [[-0.6, 0.865, 1.55], [-0.45, 0.885, 1.5], [0, 0.893, 1.46], [0.45, 0.885, 1.5], [0.6, 0.865, 1.55]], 48); // strut brace
  box('engineBlack', 0.98, 0.04, 0.14, 0, 0.765, 2.25, 0.016); box('engineBlack', 0.98, 0.42, 0.07, 0, 0.55, 2.2, 0.012);                // slam panel, radiator
  box('engineMetal', 0.075, 0.018, 0.05, 0, 0.79, 2.26, 0.006); for (const x of [-0.42, -0.21, 0.21, 0.42]) cyl('engineBlack', 0.014, 0.01, x, 0.788, 2.25, { seg: 12 });
  box('engineBlack', 0.52, 0.42, 0.045, 0, 0.55, 2.14, 0.015);

  box('engineMetal', 0.6, 0.34, 0.36, 0, 0.57, 1.66, 0.03);                                       // block and head
  for (let i = 0; i < 9; i++) box('engineMetal', 0.012, 0.22, 0.375, -0.27 + i * 0.0675, 0.56, 1.66, 0.004);
  box('engineBlack', 0.59, 0.06, 0.38, 0, 0.765, 1.66, 0.02);
  box('engineCover', 0.57, 0.055, 0.37, 0, 0.815, 1.665, 0.026);                                  // styling cover
  box('engineCover', 0.46, 0.02, 0.2, 0, 0.845, 1.68, 0.01); box('engineAccent', 0.3, 0.006, 0.014, 0, 0.8565, 1.735, 0.003);
  for (let i = 0; i < 4; i++) box('engineBlack', 0.075, 0.012, 0.115, -0.165 + i * 0.11, 0.8535, 1.655, 0.006);
  for (const [x, z] of [[-0.25, 1.52], [0.25, 1.52], [-0.25, 1.81], [0.25, 1.81]]) cyl('engineAccent', 0.011, 0.008, x, 0.844, z, { seg: 18 });
  cyl('engineBlack', 0.034, 0.03, 0.21, 0.853, 1.56, { r2: 0.03 }); box('engineBlack', 0.05, 0.014, 0.012, 0.21, 0.873, 1.56, 0.004); // oil filler
  tube('engineYellow', 0.0055, [[-0.24, 0.84, 1.87], [-0.24, 0.885, 1.875], [-0.215, 0.905, 1.875], [-0.19, 0.885, 1.875], [-0.19, 0.84, 1.87]], 24); // dipstick
  // intake: air box, bellows, throttle pipe
  box('engineBlack', 0.27, 0.2, 0.3, -0.42, 0.7, 1.98, 0.03); box('engineBlack', 0.285, 0.03, 0.315, -0.42, 0.735, 1.98, 0.012);
  for (let i = 0; i < 5; i++) box('engineBlack', 0.2, 0.012, 0.014, -0.42, 0.806, 1.88 + i * 0.05, 0.004);
  const hose = new THREE.CatmullRomCurve3([[-0.42, 0.73, 1.82], [-0.43, 0.76, 1.72], [-0.4, 0.77, 1.55], [-0.32, 0.765, 1.42], [-0.12, 0.76, 1.38]].map((p) => new THREE.Vector3(...p)));
  tube('engineBlack', 0.038, hose.points.map((p) => p.toArray()), 60);
  const rings = []; for (let i = 0; i <= 26; i++) { const t = 0.12 + (i / 26) * 0.5, p = hose.getPointAt(t), d = hose.getTangentAt(t); rings.push(new THREE.TorusGeometry(0.04, 0.0055, 6, 22).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), d)).translate(p.x, p.y, p.z)); } add('engineBlack', mergeGeometries(rings));
  tube('engineMetal', 0.029, [[0.3, 0.62, 1.93], [0.34, 0.7, 1.96], [0.2, 0.745, 1.98], [-0.05, 0.73, 1.99], [-0.2, 0.66, 1.98]], 50); // charge air pipe
  for (const x of [0.12, 0]) add('engineAccent', new THREE.TorusGeometry(0.031, 0.004, 8, 28).rotateY(Math.PI / 2).translate(x, 0.742, 1.984));
  // inverter with high-voltage leads (this car has a charging flap, so it is the plug-in hybrid)
  box('engineAccent', 0.25, 0.13, 0.27, 0.43, 0.73, 1.93, 0.02); for (let i = 0; i < 7; i++) box('engineAccent', 0.2, 0.012, 0.01, 0.43, 0.799, 1.84 + i * 0.03, 0.003);
  for (const [i, x] of [0.36, 0.41, 0.46].entries()) tube('engineOrange', 0.0115, [[x, 0.73, 1.8], [x + 0.01, 0.75, 1.72], [x - 0.02 + i * 0.012, 0.735, 1.6], [0.35 + i * 0.03, 0.69, 1.48], [0.34 + i * 0.03, 0.55, 1.4]], 40);
  // battery / fuse box, coolant and washer bottles
  box('engineBlack', 0.24, 0.17, 0.19, 0.42, 0.79, 1.34, 0.018); box('engineBlack', 0.255, 0.035, 0.205, 0.42, 0.87, 1.34, 0.012); for (const x of [0.34, 0.5]) box('engineBlack', 0.03, 0.05, 0.012, x, 0.85, 1.447, 0.004);
  box('engineFluid', 0.2, 0.13, 0.16, -0.44, 0.8, 1.34, 0.045); cyl('engineBlack', 0.036, 0.035, -0.44, 0.88, 1.34, { seg: 14 }); cyl('blue Glossy', 0.03, 0.024, -0.66, 0.83, 1.92); cyl('engineBlack', 0.022, 0.05, -0.66, 0.8, 1.92);
  tube('engineBlack', 0.014, [[-0.35, 0.78, 1.36], [-0.2, 0.72, 1.35], [0, 0.7, 1.34], [0.2, 0.72, 1.36], [0.33, 0.68, 1.44]], 40); tube('engineBlack', 0.017, [[-0.36, 0.75, 1.32], [-0.3, 0.68, 1.4], [-0.31, 0.62, 1.55]], 24);

  // quilted pads under the bonnet and boot lid, following the panel above them
  for (const [part, key, x1, za, zb, gap] of [['hood', 'hoodPad', 0.66, 1.3, 2.08, 0.007], ['trunk', 'bootPad', 0.5, -2.2, -1.96, 0.006]]) {
    const at = probe(part), nx = 44, nz = 36, rows = [];
    for (let j = 0; j <= nz; j++) { const zz = za + ((zb - za) * j) / nz; rows.push(Array.from({ length: nx + 1 }, (_, i) => { const u = i / nx, v = j / nz, xx = (-1 + 2 * u) * x1, y = at(xx, zz); const edge = Math.min(1, Math.min(u, 1 - u) * 16, Math.min(v, 1 - v) * 13), q = Math.abs(Math.sin(u * Math.PI * 6) * Math.sin(v * Math.PI * 4)) ** 0.45; return [xx, (Number.isFinite(y) ? y : 0.9) + G - gap + 0.005 - edge * (0.004 + 0.007 * q), zz]; })); }
    const n = out.length; sheet(key, rows, false); out[n].part = part;
  }

  // ---------- boot ----------
  const z = [-1.42, -1.6, -1.78, -1.92, -2.02, -2.15, -2.25], FL = 0.5;
  const low = [0.54, 0.54, 0.56, 0.61, 0.53, 0.525, 0.51], mid = [0.55, 0.55, 0.57, 0.625, 0.53, 0.525, 0.515], midY = [0.86, 0.9, 0.95, 0.955, 0.955, 0.95, 0.945];
  const top = [0.56, 0.57, 0.6, 0.64, 0.642, 0.638, 0.62], topY = [0.89, 0.95, 1.03, 1.035, 1.01, 0.975, 0.95];
  for (const s of [1, -1]) sheet('bootCarpet', [z.map((q, i) => [low[i] * s, FL, q]), z.map((q, i) => [((low[i] + mid[i]) / 2) * s, (FL + midY[i]) / 2, q]), z.map((q, i) => [mid[i] * s, midY[i], q]), z.map((q, i) => [top[i] * s, topY[i], q])], s > 0);
  sheet('bootCarpet', z.map((q, i) => Array.from({ length: 9 }, (_, k) => [(-1 + k / 4) * low[i], FL, q])));
  grid('bootCarpet', -0.56, 0.56, 12, (x, r) => [x, r[0], r[1]], [[FL, -1.42], [0.68, -1.45], [0.89, -1.49]], true);          // seat-back bulkhead
  for (const f of [true, false]) grid('bootCarpet', -0.62, 0.62, 12, (x, r) => [x, r[0] - Math.abs(x) ** 3 * 0.06, r[1] + x * x * 0.13], [[0.9, -1.83], [0.99, -1.9], [1.07, -1.935]], f); // closes the gap up to the rear screen
  grid('bootCarpet', -0.6, 0.6, 12, (x, r) => [x, r[0], r[1]], [[0.89, -1.4], [0.895, -1.65], [0.91, -1.84]], true);                 // underside of the shelf
  grid('bootCarpet', -0.52, 0.52, 12, (x, r) => [x, r[0], r[1]], [[FL, -2.25], [0.6, -2.255], [0.628, -2.265]]);              // rear trim
  box('bootMetal', 0.98, 0.008, 0.075, 0, 0.63, -2.3, 0.003); for (let i = 0; i < 4; i++) box('engineBlack', 0.86, 0.003, 0.006, 0, 0.6355, -2.275 - i * 0.015, 0.001); // sill plate
  add('bootMetal', new THREE.TorusGeometry(0.03, 0.004, 8, 28).rotateX(Math.PI / 2).translate(0, FL + 0.004, -2.12)); box('engineBlack', 0.09, 0.006, 0.05, 0, FL + 0.001, -2.12, 0.002); // floor handle
  for (const s of [1, -1]) for (const q of [-1.56, -2.14]) add('bootMetal', new THREE.TorusGeometry(0.02, 0.0035, 8, 22).rotateY(0.3).translate(0.47 * s, FL + 0.018, q)); // lashing eyes
  return out;
}
