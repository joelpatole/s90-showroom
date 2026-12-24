// Orbit camera outside, free-look camera inside, plus preset viewpoints and click-to-operate.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export const VIEWS = {
  front: { name: 'Front', pos: [4.4, 1.35, 6.4], at: [0, 0.62, 0.15] }, side: { name: 'Side', pos: [8.8, 1.1, 0], at: [0, 0.62, 0] },
  rear: { name: 'Rear', pos: [-4.4, 1.45, -6.4], at: [0, 0.65, -0.1] }, top: { name: 'Top', pos: [0.01, 9.4, 0.4], at: [0, 0.5, 0] },
  wheel: { name: 'Wheel', pos: [2.5, 0.62, 2.5], at: [0.85, 0.38, 1.61], min: 0.9 },
  driver: { name: 'Driver', eye: [0.385, 1.13, 0.0], yaw: 0, pitch: -0.2 }, passenger: { name: 'Passenger', eye: [-0.385, 1.13, 0.0], yaw: 0.3, pitch: -0.2 }, back: { name: 'Rear seat', eye: [0.0, 1.13, -0.72], yaw: 0, pitch: -0.14 },
  boot: { name: 'Boot', pos: [0.75, 1.75, -4.1], at: [0, 0.68, -1.95], min: 0.8, open: 'trunk' }, engine: { name: 'Engine', pos: [1.0, 1.95, 3.9], at: [0, 0.72, 1.65], min: 0.8, open: 'hood' },
};
const BOX = new THREE.Box3(new THREE.Vector3(-1.12, 0, -2.6), new THREE.Vector3(1.12, 1.55, 2.68));

export class Rig {
  constructor(stage, car, audio, dip) {
    Object.assign(this, { stage, car, audio, dip }); this.cam = stage.camera; const el = stage.renderer.domElement;
    const c = (this.controls = new OrbitControls(this.cam, el));
    c.enableDamping = true; c.dampingFactor = 0.07; c.maxDistance = 26; c.maxPolarAngle = Math.PI / 2 - 0.02; c.rotateSpeed = 0.6; c.zoomSpeed = 0.7; c.panSpeed = 0.5; c.autoRotateSpeed = 0.9;
    this.inside = false; this.yaw = this.pitch = this.vy = this.vp = 0; this.eye = new THREE.Vector3(); this.keys = new Set(); this.fov = 62; this.last = new THREE.Matrix4();
    let down = null;
    el.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, px: e.clientX, py: e.clientY, id: e.pointerId, moved: 0 }; if (this.inside) el.setPointerCapture(e.pointerId); if (this.fly) this.fly = null, (c.enabled = !this.inside); });
    el.addEventListener('pointermove', (e) => {
      if (!down || e.pointerId !== down.id) return; const dx = e.clientX - down.px, dy = e.clientY - down.py; down.px = e.clientX; down.py = e.clientY; down.moved += Math.abs(dx) + Math.abs(dy);
      if (this.inside) { const k = (this.fov / 62) * 0.0032; this.yaw += dx * k; this.pitch += dy * k; this.vy = dx * k; this.vp = dy * k; }
    });
    const up = (e) => { if (down && e.type === 'pointerup' && down.moved < 6) this.pick(e.clientX, e.clientY); down = null; };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', (e) => { if (!this.inside) return; e.preventDefault(); this.fov = THREE.MathUtils.clamp(this.fov + e.deltaY * 0.03, 24, 78); }, { passive: false });
    this.ray = new THREE.Raycaster(); this.ray.layers.enable(1);
  }

  go(id, instant = false) {
    const v = VIEWS[id]; this.view = id; if (v.open && !this.car.isOpen(v.open)) this.car.toggle(v.open);
    const pos = this.#fit(v);
    const enter = () => {
      this.fly = null; this.inside = this.stage.skipReflection = !!v.eye; this.controls.enabled = !this.inside; this.audio.setInside(this.inside);
      this.cam.near = this.inside ? 0.02 : 0.1; this.cam.fov = this.inside ? this.fov : this.#outFov(); this.cam.updateProjectionMatrix(); this.vy = this.vp = 0;
      if (v.eye) { this.eye.set(...v.eye); this.yaw = v.yaw; this.pitch = v.pitch; } else { this.controls.minDist = v.min; this.cam.position.copy(pos); this.controls.target.set(...v.at); this.controls.update(); }
    };
    if (instant) enter();
    else if (this.inside || v.eye) { this.dip.classList.add('on'); clearTimeout(this.dt); this.dt = setTimeout(() => { enter(); this.dip.classList.remove('on'); }, 260); } // cut through black instead of flying through the roof
    else { // swing around the car rather than through it
      const from = new THREE.Spherical().setFromVector3(this.cam.position.clone().sub(this.controls.target)), to = new THREE.Spherical().setFromVector3(pos.clone().sub(new THREE.Vector3(...v.at)));
      let d = to.theta - from.theta; d = Math.atan2(Math.sin(d), Math.cos(d)); to.theta = from.theta + d;
      this.controls.minDist = v.min; this.controls.enabled = false;
      this.fly = { t: 0, d: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.01 : 1.5, from, to, a: this.controls.target.clone(), b: new THREE.Vector3(...v.at) };
    }
    this.onview?.();
  }

  #outFov() { return this.cam.aspect < 1 ? 46 : 32; }
  /** how much further away the camera must be for the car to fit a narrow window */
  #back() {
    const wide = innerWidth > 860, free = (innerWidth - (wide ? 440 : 0)) / innerHeight; // side panels cover part of a wide window
    return Math.max(1, ((wide ? 1.24 : 1.08) * Math.tan(THREE.MathUtils.degToRad(16))) / (free * Math.tan(THREE.MathUtils.degToRad(this.#outFov() / 2))));
  }
  /** slides the picture up by a fraction of the window so a bottom sheet does not cover the car */
  shift(f) { const w = innerWidth, h = innerHeight; if (f) this.cam.setViewOffset(w, h, 0, h * f, w, h); else this.cam.clearViewOffset(); this.lf = 0; }
  #fit(v) { if (!v.pos) return null; const at = new THREE.Vector3(...v.at); this.k = this.#back(); return new THREE.Vector3(...v.pos).sub(at).multiplyScalar(this.k).add(at); }
  resized() {
    this.onresize?.(); if (this.inside) return; const k = this.#back(), t = this.controls.target;
    if (this.k && !this.fly) this.cam.position.sub(t).multiplyScalar(k / this.k).add(t); this.k = k; this.cam.fov = this.#outFov(); this.cam.updateProjectionMatrix();
  }

  update(dt) {
    const c = this.controls, cam = this.cam;
    if (this.inside) {
      if (Math.abs(this.vy) + Math.abs(this.vp) > 1e-5) { this.vy *= Math.exp(-dt * 9); this.vp *= Math.exp(-dt * 9); }
      this.pitch = THREE.MathUtils.clamp(this.pitch, -1.35, 1.2);
      const f = (this.keys.has('w') - this.keys.has('s')) * dt * 0.55, s = (this.keys.has('a') - this.keys.has('d')) * dt * 0.55;
      if (f || s) { const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw); this.eye.x += sy * f + cy * s; this.eye.z += cy * f - sy * s; this.eye.x = THREE.MathUtils.clamp(this.eye.x, -0.52, 0.52); this.eye.z = THREE.MathUtils.clamp(this.eye.z, -0.95, 0.42); }
      cam.position.copy(this.eye).add(this.car.sprung.position);
      cam.lookAt(cam.position.x + Math.sin(this.yaw) * Math.cos(this.pitch), cam.position.y + Math.sin(this.pitch), cam.position.z + Math.cos(this.yaw) * Math.cos(this.pitch));
      if (Math.abs(cam.fov - this.fov) > 0.02) { cam.fov += (this.fov - cam.fov) * Math.min(1, dt * 10); cam.updateProjectionMatrix(); }
    } else if (this.fly) {
      const f = this.fly; f.t = Math.min(1, f.t + dt / f.d); const e = f.t < 0.5 ? 4 * f.t ** 3 : 1 - (-2 * f.t + 2) ** 3 / 2, L = THREE.MathUtils.lerp;
      const s = new THREE.Spherical(Math.max(L(f.from.radius, f.to.radius, e), 0.1) , L(f.from.phi, f.to.phi, e), L(f.from.theta, f.to.theta, e));
      const dir = new THREE.Vector3().setFromSpherical(s).normalize(); c.target.lerpVectors(f.a, f.b, e);
      s.radius = Math.max(s.radius, Math.min(this.#exit(c.target, dir) + 0.25, L(f.from.radius, f.to.radius, 0.5) + 3) * Math.sin(Math.PI * e)); cam.position.setFromSpherical(s).add(c.target); cam.lookAt(c.target);
      if (f.t === 1) { this.fly = null; c.enabled = true; c.update(); }
    } else {
      const dir = cam.position.clone().sub(c.target).normalize(); const t = c.target; t.x = THREE.MathUtils.clamp(t.x, -1.2, 1.2); t.y = THREE.MathUtils.clamp(t.y, 0.15, 1.4); t.z = THREE.MathUtils.clamp(t.z, -2.6, 2.6);
      c.minDistance = c.minDist ?? this.#exit(t, dir) + 0.3; c.update(); if (cam.position.y < 0.12) cam.position.y = 0.12;
    }
    cam.updateMatrixWorld(); const moved = !cam.matrixWorld.equals(this.last) || Math.abs(cam.fov - (this.lf ?? 0)) > 0.01; this.last.copy(cam.matrixWorld); this.lf = cam.fov; return moved;
  }
  /** distance from a point inside the car to the edge of its bounding box */
  #exit(o, d) { let t = 1e9; for (const a of ['x', 'y', 'z']) if (Math.abs(d[a]) > 1e-5) t = Math.min(t, ((d[a] > 0 ? BOX.max[a] : BOX.min[a]) - o[a]) / d[a]); return Math.max(0, t); }

  /** click the car itself to operate the part under the pointer */
  pick(x, y) {
    const el = this.stage.renderer.domElement, r = el.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), this.cam);
    const hit = this.ray.intersectObjects(this.car.meshes, false)[0]; if (!hit) return;
    const { part, key } = hit.object.userData, car = this.car, S = car.state;
    if (part.startsWith('window')) { car.toggle(this.inside ? part : part.replace('window', 'door')); } else if (/^(door|trunk|hood|sunroof)/.test(part)) car.toggle(part);
    else if (part === 'steering') { this.audio.horn(true); setTimeout(() => this.audio.horn(false), 260); }
    else if (key === 'crystal' || key === 'gauge' || (key === 'CenterConsole' && this.inside)) car.startStop();
    else if (/^(drl|head|low|high|Headlight)/.test(key)) car.set('lights', S.lights === 'off' ? 'low' : 'off');
    else if (/^(tail|Taillight)/.test(key)) car.set('lights', S.lights === 'low' ? 'off' : 'low');
    else if (part.startsWith('wiper') || (key === 'glass' && this.inside)) car.set('wipers', !S.wipers);
  }
}
