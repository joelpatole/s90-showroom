import '@fontsource-variable/hanken-grotesk';
import './style.css';
import * as THREE from 'three';
import { Stage } from './stage.js';
import { createMaterials, setPaint, setTrim } from './materials.js';
import { CarAudio } from './audio.js';
import { Car } from './car.js';
import { Rig } from './cameras.js';
import { createUI } from './ui.js';

const canvas = document.getElementById('view'), loader = document.getElementById('loader');
const setProgress = (f, text) => { loader.querySelector('i').style.width = f * 100 + '%'; if (text) loader.querySelector('span').textContent = text; };
const fail = (msg) => { loader.classList.add('error'); loader.querySelector('span').textContent = msg; };

async function boot() {
  let stage;
  try { stage = new Stage(canvas); } catch (e) { console.error(e); return fail('This browser could not start WebGL. Turn on hardware acceleration and reload.'); }
  let dirty = 30; const redraw = (n = 3) => (dirty = Math.max(dirty, n));
  stage.onchange = redraw; THREE.DefaultLoadingManager.onProgress = () => redraw();
  const audio = new CarAudio(), materials = createMaterials(stage.renderer.capabilities.getMaxAnisotropy());
  const car = new Car(materials, audio);
  await car.load('models/s90.glb', (e) => setProgress(0.8 * Math.min(1, e.loaded / (e.total || 1.1e7))));
  stage.scene.add(car.root);
  const rig = new Rig(stage, car, audio, document.getElementById('dip'));

  const app = {
    stage, car, rig, audio, redraw, paint: 'denim', trim: 'brown', env: 'studio', turntable: false,
    setPaint(id) { app.paint = id; setPaint(materials, id); redraw(); ui.sync(); },
    async setTrim(id) { app.trim = id; ui.sync(); await setTrim(materials, id); redraw(10); },
    setEnv(id) { app.env = id; stage.setEnv(id); car.darkScene = !!stage.isDark(); redraw(10); ui.sync(); },
    setTurntable(v) { app.turntable = v; rig.controls.autoRotate = v; ui.sync(); redraw(); },
  };
  const ui = createUI(app);
  car.addEventListener('change', () => { ui.sync(); redraw(); });
  app.setEnv('studio');

  // compile every combination of lamp groups up front, so switching lights on does not stutter
  setProgress(0.9, 'Preparing materials');
  for (const [a, b] of [[1, 1], [1, 0], [0, 1], [0, 0]]) { car.lights.visible = !!a; car.cabinLights.visible = !!b; await stage.renderer.compileAsync(stage.scene, stage.camera); }
  setProgress(1); stage.resize(); rig.go('front', true);

  document.addEventListener('visibilitychange', () => { prev = performance.now(); if (document.hidden) audio.horn(false); redraw(); });

  // checked every frame, so a resize during loading or in a background tab is never missed
  let prev = performance.now(), shadowTick = 0, vw = 0, vh = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const ms = now - prev; prev = now; const dt = Math.min(ms / 1000, 0.05);
    if (innerWidth && innerHeight && (vw !== innerWidth || vh !== innerHeight)) { vw = innerWidth; vh = innerHeight; stage.resize(); rig.resized(); redraw(); }
    const s = car.update(dt), cam = rig.update(dt);
    if (car.speed) stage.floorU.uScroll.value = car.distance % 700;
    stage.floorU.uTail.value = car.roadGlow;
    if (s.shadow && shadowTick++ % 2 === 0) stage.renderer.shadowMap.needsUpdate = true;
    if (s.moving || cam) redraw(2);
    if (dirty > 0) { if (dirty === 1) stage.renderer.shadowMap.needsUpdate ||= s.shadow; dirty--; stage.render(); if (ms < 200) stage.adapt(ms); }
    ui.frame();
  }
  requestAnimationFrame(frame);
  if (import.meta.env.DEV) window.__s90 = { app, stage, car, rig, materials, THREE };
  setTimeout(() => loader.classList.add('done'), 150);
}
boot().catch((e) => { console.error(e); fail('The car model could not be loaded. Check that public/models/s90.glb exists, then reload.'); });
