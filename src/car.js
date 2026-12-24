// Loads the converted model, builds hinges/pivots and runs every function of the car.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { INTERIOR_LAYER } from './stage.js';
import { createScreens } from './screens.js';
import { openness } from './materials.js';

const G = 0.0223, D = THREE.MathUtils.degToRad;
const V = (x, y, z) => new THREE.Vector3(x, y - G, z);
const Y = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);

// name: [pivot, axis, angle when open, seconds]
const HINGES = {
  door_fl: [V(0.875, 0.7, 0.91), Y, D(-62), 1.1], door_fr: [V(-0.875, 0.7, 0.91), Y, D(62), 1.1],
  door_rl: [V(0.885, 0.7, -0.115), Y, D(-60), 1.1], door_rr: [V(-0.885, 0.7, -0.115), Y, D(60), 1.1],
  trunk: [V(0, 1.06, -1.8), X, D(72), 1.7], hood: [V(0, 0.98, 1.02), X, D(-44), 1.5],
};
// side glass runs on a 1.9 m radius, so it is swung about the centre of that arc
const WINDOWS = { window_fl: [1, 0.2], window_fr: [-1, 0.2], window_rl: [1, 0.15], window_rr: [-1, 0.15] };
const WHEELS = { fl: V(0.82, 0.3806, 1.61), fr: V(-0.82, 0.3806, 1.61), rl: V(0.82, 0.3806, -1.33), rr: V(-0.82, 0.3806, -1.33) };
const CLOSURES = ['door_fl', 'door_fr', 'door_rl', 'door_rr', 'trunk', 'hood'];
const UNSEEN = /^(engine|hoodPad|boot|Headlight Insides|Taillight|disc|caliper|null|Metal Rough|metal_rough|chrome\.001|crystal|gauge)/; // not worth drawing in the floor reflection
const size2 = new THREE.Vector2();
const WHEEL_R = 0.36;
export const OPENINGS = [...Object.keys(HINGES), ...Object.keys(WINDOWS), 'sunroof'];

function flatten(g) {
  const n = g.attributes.normal, a = new THREE.Vector3(), v = new THREE.Vector3(); for (let i = 0; i < n.count; i++) a.add(v.fromBufferAttribute(n, i)); a.normalize();
  const o = new Float32Array(n.count * 3); for (let i = 0; i < n.count; i++) a.toArray(o, i * 3); g.setAttribute('normal', new THREE.BufferAttribute(o, 3));
}

// wiper arms from parked to fully up, in 7.5 degree steps: fitted to the windscreen so the blades follow its curve
const SWEEP = {
  l: [[0, 0, 0, 1], [-0.0015, -0.05721, -0.0317, 0.99786], [-0.00355, -0.11485, -0.06203, 0.99144], [-0.00533, -0.17201, -0.09207, 0.98077], [-0.00778, -0.22848, -0.12162, 0.96589], [-0.01635, -0.28312, -0.15228, 0.94678], [-0.02009, -0.33766, -0.18026, 0.92363], [-0.02695, -0.39059, -0.2078, 0.8964], [-0.03415, -0.44193, -0.23431, 0.86523], [-0.03488, -0.49365, -0.25545, 0.83056], [-0.0362, -0.54392, -0.27401, 0.79231], [-0.05084, -0.58792, -0.29896, 0.74993]],
  r: [[0, 0, 0, 1], [0.01712, -0.05916, -0.02815, 0.9977], [0.01648, -0.11565, -0.06065, 0.9913], [0.01617, -0.17114, -0.09384, 0.98063], [-0.00035, -0.22101, -0.1352, 0.96585], [0.00093, -0.27426, -0.16825, 0.94682], [0.00283, -0.32697, -0.1994, 0.92375], [0.00601, -0.3794, -0.22774, 0.89675], [0.00569, -0.42917, -0.25686, 0.86591], [0.00725, -0.47832, -0.28279, 0.83138], [0.00849, -0.52597, -0.30656, 0.79329], [0.00802, -0.57082, -0.32998, 0.75181]],
};
for (const k in SWEEP) SWEEP[k] = SWEEP[k].map((q) => new THREE.Quaternion().fromArray(q).normalize());

export class Car extends EventTarget {
  constructor(materials, audio) {
    super();
    this.m = materials; this.audio = audio; this.root = new THREE.Group(); this.sprung = new THREE.Group(); this.root.add(this.sprung);
    this.pivots = {}; this.act = {}; this.meshes = [];
    this.state = { lights: 'off', fog: false, indicator: 'none', brake: false, reverse: false, cabin: false, engine: 'off', drive: false, wipers: false, steer: 0, throttle: 0 };
    this.rpm = 0; this.speed = 0; this.distance = 0; this.time = 0; this.lampLevel = {}; this.blinkT = 0; this.wipeT = 0;
    for (const n of OPENINGS) this.act[n] = { v: 0, t: 0, s: HINGES[n]?.[3] ?? (n === 'sunroof' ? 2.4 : 1.8) };
    this.screens = createScreens(materials);
  }

  async load(url, onProgress) {
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url, onProgress);
    gltf.scene.updateMatrixWorld(true);
    const nodes = []; gltf.scene.traverse((o) => o.isMesh && nodes.push(o));
    const group = (name, parent, pos) => { const g = new THREE.Group(); g.name = name; g.position.copy(pos); parent.add(g); parent.updateWorldMatrix(true, true); return (this.pivots[name] = g); };
    for (const [n, h] of Object.entries(HINGES)) group(n, this.sprung, h[0]);
    for (const [n, w] of Object.entries(WINDOWS)) group(n, this.pivots[n.replace('window', 'door')], new THREE.Vector3(-1.013 * w[0], 0.397 - G, 0).sub(this.pivots[n.replace('window', 'door')].position));
    group('sunroof', this.sprung, V(0, 1.41, -0.84));
    group('steering', this.sprung, V(0.3857, 0.8649, 0.5411));
    group('wiper_l', this.sprung, new THREE.Vector3(0.625, 0.99, 1.12)); group('wiper_r', this.sprung, new THREE.Vector3(0.075, 0.99, 1.205)); // spindles, under the bonnet edge
    for (const [k, p] of Object.entries(WHEELS)) { group('knuckle_' + k, this.root, p); group('wheel_' + k, this.pivots['knuckle_' + k], new THREE.Vector3()); }
    this.root.updateMatrixWorld(true);

    for (const o of nodes) {
      const [part, key] = (o.userData.part ? [o.userData.part, o.userData.key] : o.name.split('|'));
      const g = o.geometry; if (g.attributes.color) { g.setAttribute('aAO', g.attributes.color); g.deleteAttribute('color'); }
      if (key === 'mirror') flatten(g); // the source glass is slightly wavy
      let mat = this.m[key]; if (!mat) { console.warn('no material for', key); mat = this.m.Plastic; }
      o.material = mat; o.userData.part = part; o.userData.key = key;
      const interior = !!o.userData.interior; if (interior || UNSEEN.test(key)) o.layers.set(INTERIOR_LAYER);
      o.receiveShadow = !mat.transparent; o.castShadow = !mat.transparent && (!interior || key === 'Shell');
      if (mat.transparent) o.renderOrder = /^glass/.test(key) ? 5 : key === 'headLens' || key === 'lensClear' || key === 'tailGlass' ? 4 : 2;
      const parent = part === 'body' ? this.sprung : part.startsWith('caliper') ? this.pivots['knuckle_' + part.slice(8)] : this.pivots[part];
      (parent ?? this.sprung).attach(o); this.meshes.push(o);
    }
    this.#lamps(); this.#exhaust();
    return this;
  }

  #lamps() {
    // real light sources; only enabled while a lamp is on so the default view stays cheap
    const L = (this.lights = new THREE.Group()), I = (this.cabinLights = new THREE.Group()); L.visible = I.visible = false; this.sprung.add(L, I);
    const spot = (x) => { const s = new THREE.SpotLight('#e8f1ff', 0, 32, 0.52, 0.75, 1.6); s.position.set(x, 0.72, 2.46); s.target.position.set(x * 1.4, 0.1, 10); L.add(s, s.target); return s; };
    this.head = [spot(0.68), spot(-0.68)];
    this.cabinLight = new THREE.PointLight('#ffdcae', 0, 2.6, 1.6); this.cabinLight.position.set(0, 1.24, 0.05); I.add(this.cabinLight);
    this.bootLight = new THREE.PointLight('#fff1de', 0, 2, 1.6); this.bootLight.position.set(0.3, 0.93, -2.02); I.add(this.bootLight);
    const beamMat = (this.beamMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { k: { value: 0 } },
      vertexShader: 'varying float d; varying vec3 n, v; void main(){ d = position.z; vec4 p = modelViewMatrix * vec4(position,1.); n = normalize(normalMatrix * normal); v = normalize(-p.xyz); gl_Position = projectionMatrix * p; }',
      fragmentShader: 'varying float d; varying vec3 n, v; uniform float k; void main(){ float f = pow(abs(dot(normalize(n), normalize(v))), 2.2) * pow(max(0., 1. - d), 2.6) * smoothstep(0., .03, d); gl_FragColor = vec4(vec3(.82,.9,1.) * f * k, 1.); }',
    }));
    const cone = new THREE.CylinderGeometry(1.5, 0.05, 1, 40, 12, true).translate(0, 0.5, 0).rotateX(Math.PI / 2);
    this.beams = [0.68, -0.68].map((x) => { const b = new THREE.Mesh(cone, beamMat); b.scale.set(1, 0.42, 6.5); b.position.set(x, 0.71, 2.38); b.rotation.x = 0.05; b.renderOrder = 8; b.raycast = () => {}; L.add(b); return b; });
  }

  #exhaust() {
    // all puffs are one draw call
    const N = 22, g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('look', new THREE.BufferAttribute(new Float32Array(N * 2), 2).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { h: { value: 500 } },
      vertexShader: 'attribute vec2 look; varying float a; uniform float h; void main(){ a = look.y; vec4 p = modelViewMatrix * vec4(position,1.); gl_Position = projectionMatrix * p; gl_PointSize = a > 0. ? look.x * h * projectionMatrix[1][1] / -p.z : 0.; }',
      fragmentShader: 'varying float a; void main(){ float d = length(gl_PointCoord - .5) * 2.; gl_FragColor = vec4(vec3(.32,.35,.38), a * pow(max(0., 1. - d), 1.6)); }',
    });
    const o = (this.smoke = new THREE.Points(g, m)); o.frustumCulled = false; o.visible = false; o.layers.set(INTERIOR_LAYER); o.raycast = () => {}; o.renderOrder = 7; this.root.add(o); // left out of the floor reflection
    o.onBeforeRender = (r) => { m.uniforms.h.value = r.getDrawingBufferSize(size2).y / 2; };
    this.puffs = Array.from({ length: N }, (_, i) => ({ life: i / N, side: i % 2 ? 1 : -1, r: Math.random(), on: false }));
  }

  emit() { this.dispatchEvent(new Event('change')); }
  isOpen(n) { return this.act[n].t > 0.5; }
  toggle(n) {
    const a = this.act[n]; a.t = a.t > 0.5 ? 0 : 1;
    if (n.startsWith('window') || n === 'sunroof') this.audio.motor(a.s); else if (a.t) this.audio.latch();
    this.emit();
  }
  all(open, filter = /./) { let n = 0; for (const k of OPENINGS) if (filter.test(k) && this.act[k].t !== +open) { this.act[k].t = +open; n++; } if (n && open) this.audio.latch(); this.emit(); }
  set(k, v) { if (this.state[k] === v) return; this.state[k] = v; if (k === 'lights' || k === 'fog' || k === 'cabin') this.audio.click(); if (k === 'indicator') this.blinkT = 0; this.emit(); }
  startStop() {
    if (this.state.engine === 'off') { this.state.engine = 'cranking'; this.crank = 0; this.audio.start(); if (this.state.lights === 'off') this.state.lights = 'drl'; }
    else { this.state.engine = 'off'; this.state.drive = false; this.state.throttle = 0; this.audio.stop(); }
    this.emit();
  }

  /** Advances the car; returns { moving, shadow } so the caller knows whether to redraw. */
  update(dt) {
    dt = Math.min(dt, 0.05); this.time += dt;
    const S = this.state, P = this.pivots; let moving = false, shadow = false;
    for (const [n, a] of Object.entries(this.act)) {
      if (a.v === a.t) continue;
      const was = a.v; a.v = a.t > a.v ? Math.min(a.t, a.v + dt / a.s) : Math.max(a.t, a.v - dt / a.s); moving = shadow = true;
      const e = a.v * a.v * (3 - 2 * a.v);
      const slot = CLOSURES.indexOf(n); if (slot >= 0) openness.value[slot] = a.v;
      if (HINGES[n]) { P[n].quaternion.setFromAxisAngle(HINGES[n][1], HINGES[n][2] * e); if (a.v === 0 && was > 0) this.audio.thunk(n === 'hood' || n === 'trunk' ? 0.8 : 1); }
      else if (WINDOWS[n]) P[n].rotation.z = -WINDOWS[n][0] * WINDOWS[n][1] * e;
      else { const lift = Math.min(1, e * 4), sl = Math.max(0, (e - 0.25) / 0.75); P.sunroof.position.set(0, 1.41 - G + 0.045 * lift - 0.05 * sl, -0.84 - 0.5 * sl); P.sunroof.rotation.x = 0.02 * lift + -0.075 * sl; }
    }

    // engine
    let target = 0;
    if (S.engine === 'cranking') { this.crank += dt; target = this.crank < 0.75 ? 260 : 1500; if (this.crank > 1.15) { S.engine = 'on'; this.emit(); } }
    else if (S.engine === 'on') target = S.drive ? 900 + ((this.speed * 62) % 2100) + S.throttle * 900 : 780 + S.throttle * 5000;
    const rate = target > this.rpm ? (S.engine === 'cranking' ? 9 : 3.6) : S.engine === 'off' ? 5 : 2.2;
    this.rpm += (target - this.rpm) * Math.min(1, dt * rate); if (this.rpm < 4) this.rpm = 0;
    if (S.engine !== 'off' || this.rpm) moving = true;
    this.audio.engine(this.rpm, S.throttle, S.drive ? this.speed : 0);
    const r = this.rpm / 780, shake = S.engine === 'cranking' ? 0.0011 : 0.00016 * Math.min(r, 2.5) + S.throttle * 0.0004;
    this.sprung.position.y = this.rpm ? Math.sin(this.time * 71) * shake : 0;
    this.sprung.rotation.z = this.rpm ? Math.sin(this.time * 57) * shake * 0.7 + (S.drive ? 0 : -S.throttle * 0.0035) : 0;

    // rolling road
    const vT = S.drive && S.engine === 'on' ? (S.brake ? 0 : S.throttle ? 34 : 14) : 0, acc = S.brake ? 9 : 4;
    this.speed += THREE.MathUtils.clamp(vT - this.speed, -acc * dt, acc * dt); if (this.speed < 0.01) this.speed = 0;
    if (this.speed) { this.distance += this.speed * dt; moving = true; for (const k in WHEELS) P['wheel_' + k].rotation.x += (this.speed * dt) / WHEEL_R; this.sprung.position.y += Math.sin(this.time * 9) * 0.0012 * Math.min(1, this.speed / 14); }
    this.sprung.rotation.x += ((S.brake && this.speed > 1 ? 0.012 : 0) - this.sprung.rotation.x) * Math.min(1, dt * 5);

    // steering (the road wheels turn about 1/14 of the steering wheel)
    this.steerV = this.steerV ?? 0; const ds = S.steer - this.steerV;
    if (Math.abs(ds) > 1e-3) {
      this.steerV += ds * Math.min(1, dt * 7); moving = shadow = true;
      P.knuckle_fl.rotation.y = P.knuckle_fr.rotation.y = this.steerV * D(27);
      P.steering.quaternion.setFromAxisAngle(new THREE.Vector3(0, -0.279, 0.96), -this.steerV * D(400));
    }

    // wipers: finish the stroke before parking
    if (S.wipers || this.wipeT > 0) {
      const was = this.wipeT; this.wipeT += dt / 1.35; if (this.wipeT >= 1) this.wipeT = S.wipers ? this.wipeT % 1 : 0;
      if (this.wipeT < was) this.audio.wipe();
      const a = (0.5 - 0.5 * Math.cos(this.wipeT * Math.PI * 2)); moving = shadow = true;
      for (const k of ['l', 'r']) { const S = SWEEP[k], n = (S.length - 1) * a, i = Math.min(S.length - 2, Math.floor(n)); P['wiper_' + k].quaternion.slerpQuaternions(S[i], S[i + 1], n - i); }
    }

    if (this.#updateLamps(dt)) moving = true;
    if (this.#updatePuffs(dt)) moving = true;
    this.screens.update(this, dt);
    return { moving, shadow };
  }

  #updateLamps(dt) {
    const S = this.state, m = this.m; let ch = false;
    const powered = S.engine !== 'off', low = S.lights === 'low' || S.lights === 'high', high = S.lights === 'high', park = low || S.lights === 'drl';
    let blink = 0;
    if (S.indicator !== 'none') { const was = this.blinkT % 0.7 < 0.35; this.blinkT += dt; const on = this.blinkT % 0.7 < 0.35; if (on !== was) this.audio.tick(on); blink = +on; ch = true; }
    const L = blink && S.indicator !== 'right' ? 1 : 0, R = blink && S.indicator !== 'left' ? 1 : 0;
    const door = OPENINGS.some((n) => n.startsWith('door') && this.act[n].v > 0.02), cabin = S.cabin || door;
    const want = {
      drl: park ? (low ? 3.2 : 6) : 0, low: low ? 1 : 0, high: high ? 1 : 0, fog: S.fog ? 1 : 0, tail: low ? 1 : S.lights === 'drl' ? 0.55 : 0, brake: S.brake ? 1 : 0, rev: S.reverse ? 1 : 0, tl: L, tr: R, cabin: cabin ? 1 : 0, boot: this.act.trunk.v > 0.05 ? 1 : 0, screen: powered || cabin ? 1 : 0,
    };
    const v = this.lampLevel;
    for (const k in want) { const c = v[k] ?? 0, d = want[k] - c; if (Math.abs(d) < 1e-3) { v[k] = want[k]; continue; } v[k] = c + d * Math.min(1, dt * (k === 'cabin' || k === 'screen' ? 4 : 16)); ch = true; }
    m.drl.emissiveIntensity = v.drl; m.drlReflector.emissiveIntensity = v.drl * 0.7; m.lowBeam1.emissiveIntensity = v.low * 3; m.lowBeam2.emissiveIntensity = v.low * 3; m.headEmitter.emissiveIntensity = v.low * 4; m.highBeam.emissiveIntensity = v.high * 5;
    m.fogBulb.emissiveIntensity = v.fog * 7; m.fogReflector.emissiveIntensity = v.fog * 1.2;
    const t = v.tail, b = v.brake;
    m.tailLamp.emissiveIntensity = t * 1.5 + b * 0.5; m.tailLampUpper.emissiveIntensity = t * 0.7 + b * 4; m.tailLampTrunk.emissiveIntensity = t * 1.1 + b * 3.6;
    m.tailDiff.emissiveIntensity = t * 0.8 + b * 0.3; m.tailDiffUpper.emissiveIntensity = t * 0.35 + b * 1.8; m.tailDiffTrunk.emissiveIntensity = t * 0.6 + b * 1.6;
    m.reverse.emissiveIntensity = v.rev * 5; m.turnL.emissiveIntensity = v.tl * 5; m.turnR.emissiveIntensity = v.tr * 5; m.turnReflectorL.emissiveIntensity = v.tl * 3; m.turnReflectorR.emissiveIntensity = v.tr * 3;
    m.crystal.emissiveIntensity = 0.05 + v.screen * 0.5;
    const dark = this.darkScene ? 1 : 0.35;
    for (const s of this.head) s.intensity = (v.low * 55 + v.high * 90 + v.fog * 14) * dark;
    this.head.forEach((s) => (s.target.position.y = 0.1 + v.high * 0.75));
    this.beamMat.uniforms.k.value = this.darkScene ? v.low * 0.045 + v.high * 0.06 : 0; this.beams.forEach((x) => (x.visible = this.beamMat.uniforms.k.value > 0.002));
    this.roadGlow = (t * 0.3 + b) * (this.darkScene ? 1 : 0.15); this.cabinLight.intensity = v.cabin * 0.75; this.bootLight.intensity = v.boot * 0.7;
    this.lights.visible = v.low + v.high + v.fog > 0.002; this.cabinLights.visible = v.cabin + v.boot > 0.002;
    return ch;
  }
  #updatePuffs(dt) {
    const run = this.rpm > 300, T = this.state.throttle, pos = this.smoke.geometry.attributes.position, look = this.smoke.geometry.attributes.look; let any = false;
    if (!run && !this.smoke.visible) return false;
    this.puffs.forEach((u, i) => {
      u.life += dt * (0.55 + T * 0.8); if (u.life >= 1) { u.life %= 1; u.on = run; u.r = Math.random(); }
      if (!u.on) return look.setXY(i, 0, 0); any = true; const l = u.life;
      pos.setXYZ(i, u.side * (0.63 + (u.r - 0.5) * 0.14), 0.31 + l * l * 0.35, -2.44 - l * (0.55 + T * 0.5) - this.speed * l * 0.05);
      look.setXY(i, 0.07 + l * 0.42, 0.16 * (1 - l) * Math.min(1, l * 8) * (0.7 + T));
    });
    pos.needsUpdate = look.needsUpdate = true; this.smoke.visible = any || run; return any;
  }
}
