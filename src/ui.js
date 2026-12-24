import { ENVS } from './stage.js';
import { PAINTS, TRIMS } from './materials.js';
import { VIEWS } from './cameras.js';
import * as THREE from 'three';

const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; };
const NAMES = { door_fl: 'Front left door', door_fr: 'Front right door', door_rl: 'Rear left door', door_rr: 'Rear right door', trunk: 'Boot', hood: 'Bonnet', sunroof: 'Sunroof', window_fl: 'Front left window', window_fr: 'Front right window', window_rl: 'Rear left window', window_rr: 'Rear right window' };

// Plan view of the car, front at the top, in centimetres. Each part is a button.
const PLAN = `
<svg class="plan" viewBox="-168 -262 336 520" role="group" aria-label="Plan of the car. Select a part to open or close it.">
  <path class="shell" d="M-58-248C-30-253 30-253 58-248 78-243 88-226 91-196L93-90 92 90 90 190C87 226 78 240 56 244 26 248-26 248-56 244-78 240-87 226-90 190L-92 90-93-90-91-196C-88-226-78-243-58-248Z"/>
  <g class="tyres"><rect x="-96" y="-194" width="9" height="66" rx="3"/><rect x="87" y="-194" width="9" height="66" rx="3"/><rect x="-96" y="100" width="9" height="66" rx="3"/><rect x="87" y="100" width="9" height="66" rx="3"/></g>
  <path class="glassline" d="M-68-112C-30-126 30-126 68-112L58-38C25-46-25-46-58-38ZM-56 122C-25 130 25 130 56 122L62 188C25 196-25 196-62 188Z"/>
  <g data-part="hood" class="part"><path d="M-78-104-76-216C-60-238 60-238 76-216L78-104C40-134-40-134-78-104Z"/><text y="-168">Bonnet</text></g>
  <g data-part="trunk" class="part"><path d="M-62 194C-25 202 25 202 62 194L60 234C30 240-30 240-60 234Z"/><text y="224">Boot</text></g>
  <g data-part="sunroof" class="part"><rect x="-44" y="-16" width="88" height="100" rx="9"/><text y="39">Sunroof</text></g>
  ${[['fl', -1, -91, 13, 62], ['fr', 1, -91, 13, -62], ['rl', -1, 15, 108, 60], ['rr', 1, 15, 108, -60]].map(([k, s, a, b, r]) => `
  <g data-part="door_${k}" class="part door" style="--r:${r}deg;transform-origin:${s * 87}px ${a}px"><rect x="${s < 0 ? -93 : 73}" y="${a}" width="20" height="${b - a - 3}" rx="5"/></g>
  <g data-part="window_${k}" class="part win"><rect class="hit" x="${s < 0 ? -168 : 118}" y="${(a + b) / 2 - 27}" width="50" height="54" rx="8"/><path d="M${s * 143 - 13} ${(a + b) / 2 + 12}v-17q0-8 8-8h18v25z"/><path class="arrow" d="M${s * 143 - 5} ${(a + b) / 2 - 1}l5 6 5-6"/></g>`).join('')}
</svg>`;

export function createUI(app) {
  const { car, rig, audio } = app, ui = document.getElementById('ui');
  const seg = (name, opts) => `<div class="seg" role="radiogroup" aria-label="${name}">${opts.map(([v, l]) => `<button role="radio" data-set="${name}" data-v="${v}">${l}</button>`).join('')}</div>`;
  const tog = (k, l, key) => `<button class="tog" data-tog="${k}" aria-pressed="false"${key ? ` title="${l} (${key})"` : ''}>${l}</button>`;
  ui.append(
    h(`<header><b>S90</b><span id="status" role="status"></span></header>`),
    h(`<nav class="top"><button class="ghost" data-act="turntable" aria-pressed="false">Turntable</button><button class="ghost" data-act="mute" aria-pressed="true">Sound</button><button class="ghost" data-act="hide" aria-pressed="false" title="Hide controls (Tab)">Hide controls</button></nav>`),
    h(`<section class="card left" data-tab="open"><h2>Open and close</h2>${PLAN}<div class="row two"><button class="btn" data-act="openall">Open all</button><button class="btn" data-act="closeall">Close all</button></div></section>`),
    h(`<section class="card right" data-tab="look">
      <h2>Lights</h2>${seg('lights', [['off', 'Off'], ['drl', 'Running'], ['low', 'Low'], ['high', 'High']])}
      <div class="grid">${tog('fog', 'Fog')}${tog('cabin', 'Cabin', 'C')}${tog('reverse', 'Reverse')}${tog('ind-left', 'Left')}${tog('ind-hazard', 'Hazard', 'X')}${tog('ind-right', 'Right')}</div>
      <h2>Paint<em id="paintname"></em></h2><div class="sw">${PAINTS.map((p) => `<button data-paint="${p.id}" aria-label="${p.name}" title="${p.name}" style="--c:${p.color}"></button>`).join('')}</div>
      <h2>Upholstery<em id="trimname"></em></h2><div class="sw">${TRIMS.map((p) => `<button data-trim="${p.id}" aria-label="${p.name}" title="${p.name}" style="--c:${p.color}"></button>`).join('')}</div>
      <h2>Setting</h2>${seg('env', Object.entries(ENVS).map(([k, e]) => [k, e.name]))}
    </section>`),
    h(`<section class="dash" data-tab="drive">
      <button class="hold" data-hold="brake">Brake</button><button class="hold" data-hold="throttle">Accelerate</button>
      <button id="start" data-act="engine" title="Start or stop the engine (E)"><i></i><span>Start</span></button>
      <button class="hold" data-act="drive" aria-pressed="false" title="Drive on a rolling road (G)">Drive</button>
      <button class="hold" data-tog="wipers" aria-pressed="false">Wipers</button><button class="hold" data-hold="horn">Horn</button>
      <label>Steer<input id="steer" type="range" min="-1" max="1" step="0.01" value="0" aria-label="Steering"/></label>
    </section>`),
    h(`<nav class="views" aria-label="Viewpoints">${Object.entries(VIEWS).map(([k, v]) => `<button data-view="${k}">${v.name}</button>`).join('')}</nav>`),
    h(`<nav class="tabs"><button data-show="open">Open</button><button data-show="drive">Drive</button><button data-show="look">Look</button></nav>`),
    h(`<p class="hint">Drag to look around, W A S D to move, scroll to zoom</p>`),
  );
  const $ = (s) => ui.querySelector(s), $$ = (s) => [...ui.querySelectorAll(s)];
  $$('.part').forEach((p) => { p.setAttribute('role', 'button'); p.setAttribute('tabindex', '0'); p.setAttribute('aria-label', NAMES[p.dataset.part]); p.append(document.createElementNS('http://www.w3.org/2000/svg', 'title')); p.lastChild.textContent = NAMES[p.dataset.part]; });

  const S = car.state;
  const indicator = (v) => car.set('indicator', S.indicator === v ? 'none' : v);
  const acts = {
    openall: () => car.all(true, /door|trunk|hood/), closeall: () => car.all(false), engine: () => car.startStop(),
    drive: () => { if (S.engine === 'off') car.startStop(); car.set('drive', !S.drive); if (S.drive) car.all(false, /door|trunk|hood/); },
    turntable: () => app.setTurntable(!app.turntable), mute: () => { audio.setMuted(!audio.muted); sync(); }, hide: () => { document.body.classList.toggle('clean'); sync(); },
  };
  const hold = (k, on) => { if (k === 'horn') audio.horn(on); else if (k === 'throttle') { if (on && S.engine === 'off') return flash('Start the engine first'); car.set('throttle', on ? 1 : 0); } else car.set(k, on); };
  ui.addEventListener('click', (e) => {
    const b = e.target.closest('[data-part],[data-act],[data-set],[data-tog],[data-paint],[data-trim],[data-view],[data-show]'); if (!b) return; const d = b.dataset;
    if (d.part) car.toggle(d.part); else if (d.act) acts[d.act](); else if (d.set === 'lights') car.set('lights', d.v); else if (d.set === 'env') app.setEnv(d.v);
    else if (d.tog?.startsWith('ind-')) indicator(d.tog.slice(4)); else if (d.tog) car.set(d.tog, !S[d.tog]); else if (d.paint) app.setPaint(d.paint); else if (d.trim) app.setTrim(d.trim); else if (d.view) rig.go(d.view);
    else if (d.show) { const c = document.body.dataset.tab; document.body.dataset.tab = c === d.show ? '' : d.show; sheet(); sync(); }
  });
  $$('[data-hold]').forEach((b) => {
    const k = b.dataset.hold, on = (e) => { e.preventDefault(); b.classList.add('on'); hold(k, true); }, off = () => { if (b.classList.contains('on')) { b.classList.remove('on'); hold(k, false); } };
    b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); on(e); }); ['pointerup', 'pointercancel', 'lostpointercapture', 'blur'].forEach((n) => b.addEventListener(n, off));
    b.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) on(e); }); b.addEventListener('keyup', off); b.addEventListener('contextmenu', (e) => e.preventDefault());
  });
  const steer = $('#steer'); steer.addEventListener('input', () => car.set('steer', -steer.value)); steer.addEventListener('dblclick', () => { steer.value = 0; car.set('steer', 0); });

  const KEYS = { 1: 'door_fl', 2: 'door_fr', 3: 'door_rl', 4: 'door_rr', b: 'trunk', h: 'hood', r: 'sunroof' };
  addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return; const k = e.key.toLowerCase();
    if ((k === 'enter' || k === ' ') && e.target.dataset?.part) { e.preventDefault(); return car.toggle(e.target.dataset.part); }
    if ('wasd'.includes(k) && k.length === 1) return void rig.keys.add(k); if (e.repeat || e.target.tagName === 'INPUT') return;
    if (KEYS[k]) car.toggle(KEYS[k]); else if (k === 'e') car.startStop(); else if (k === 'g') acts.drive(); else if (k === 'x') indicator('hazard'); else if (k === 'c') car.set('cabin', !S.cabin); else if (k === 'l') car.set('lights', { off: 'drl', drl: 'low', low: 'high', high: 'off' }[S.lights]); else if (k === 'escape') document.body.classList.remove('clean'), sync();
  });
  addEventListener('keyup', (e) => rig.keys.delete(e.key.toLowerCase())); addEventListener('blur', () => rig.keys.clear());

  // markers on the car itself
  const spots = document.getElementById('spots'), SP = [['door_fl', [0.95, 0.9, -0.03], [1, 0, 0]], ['door_rl', [0.94, 0.92, -0.9], [1, 0, 0]], ['door_fr', [-0.95, 0.9, -0.03], [-1, 0, 0]], ['door_rr', [-0.94, 0.92, -0.9], [-1, 0, 0]], ['trunk', [0, 0.99, -2.42], [0, 0.35, -1]], ['hood', [0, 0.86, 2.36], [0, 0.4, 1]], ['sunroof', [0, 1.45, -0.3], [0, 1, 0.1]]]
    .map(([part, p, n]) => { const el = h(`<button aria-label="${NAMES[part]}" tabindex="-1"><span>${NAMES[part]}</span></button>`); el.onclick = () => car.toggle(part); spots.append(el); const piv = car.pivots[part]; return { part, el, piv, p: piv.worldToLocal(new THREE.Vector3(...p)), n: new THREE.Vector3(...n) }; });
  const v = new THREE.Vector3(), w = new THREE.Vector3(), q = new THREE.Quaternion();

  let flashT; const status = $('#status');
  function flash(t) { status.textContent = t; status.classList.add('warn'); clearTimeout(flashT); flashT = setTimeout(() => { status.classList.remove('warn'); sync(); }, 1800); }
  const press = (el, on) => el.setAttribute('aria-pressed', !!on);
  function sync() {
    $$('.part').forEach((p) => { const o = car.isOpen(p.dataset.part); p.classList.toggle('open', o); p.setAttribute('aria-pressed', o); });
    SP.forEach((s) => s.el.classList.toggle('open', car.isOpen(s.part)));
    $$('[data-set]').forEach((b) => b.setAttribute('aria-checked', (b.dataset.set === 'env' ? app.env : S[b.dataset.set]) === b.dataset.v));
    $$('[data-tog]').forEach((b) => press(b, b.dataset.tog.startsWith('ind-') ? S.indicator === b.dataset.tog.slice(4) : S[b.dataset.tog]));
    $$('[data-paint]').forEach((b) => press(b, b.dataset.paint === app.paint)); $$('[data-trim]').forEach((b) => press(b, b.dataset.trim === app.trim)); $$('[data-view]').forEach((b) => press(b, b.dataset.view === rig.view));
    $('#paintname').textContent = PAINTS.find((p) => p.id === app.paint).name; $('#trimname').textContent = TRIMS.find((p) => p.id === app.trim).name;
    press($('[data-act=drive]'), S.drive); press($('[data-act=turntable]'), app.turntable); press($('[data-act=mute]'), !audio.muted); const clean = document.body.classList.contains('clean'); $('[data-act=hide]').textContent = clean ? 'Show controls' : 'Hide controls';
    const st = $('#start'); st.className = S.engine; st.querySelector('span').textContent = S.engine === 'off' ? 'Start' : S.engine === 'cranking' ? 'Starting' : 'Stop'; press(st, S.engine !== 'off');
    $$('[data-show]').forEach((b) => press(b, document.body.dataset.tab === b.dataset.show)); document.body.classList.toggle('inside', !!VIEWS[rig.view]?.eye);
    if (!status.classList.contains('warn')) lastS = '';
  }
  let lastS = '';
  const sheet = () => rig.shift(innerWidth <= 860 && !rig.inside && document.body.dataset.tab ? (document.body.dataset.tab === 'drive' ? 0.12 : 0.24) : 0);
  rig.onview = () => { sync(); setTimeout(sheet, 300); }; rig.onresize = sheet; sync();
  return {
    sync,
    frame() {
      if (!status.classList.contains('warn')) { const t = S.engine === 'on' ? (S.drive || car.speed > 0.3 ? `${Math.round(car.speed * 3.6)} km/h` : `${Math.round(car.rpm / 50) * 50} rpm`) : S.engine === 'cranking' ? 'Starting' : 'Engine off'; if (t !== lastS) status.textContent = lastS = t; }
      const show = !rig.inside; spots.hidden = !show; if (!show) return; const cam = rig.cam, W = innerWidth, H = innerHeight;
      for (const s of SP) {
        v.copy(s.p); s.piv.localToWorld(v); w.copy(s.n).applyQuaternion(s.piv.getWorldQuaternion(q)); const f = w.dot(cam.position.clone().sub(v).normalize()); v.project(cam);
        const on = f > 0.22 && v.z < 1; s.el.style.opacity = on ? 1 : 0; s.el.style.pointerEvents = on ? 'auto' : 'none'; if (on) s.el.style.transform = `translate(${((v.x + 1) / 2) * W}px,${((1 - v.y) / 2) * H}px)`;
      }
    },
  };
}
