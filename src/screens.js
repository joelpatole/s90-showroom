// Live driver display and centre screen, drawn on top of the artwork supplied with the model.
import * as THREE from 'three';
export function createScreens(m) {
  const mk = (mat, src) => {
    const c = document.createElement('canvas'); c.width = c.height = 1024; const x = c.getContext('2d'), t = new THREE.CanvasTexture(c);
    t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; mat.emissiveMap = t;
    const img = new Image(); const o = { c, x, t, img, mat }; img.onload = () => { x.drawImage(img, 0, 0, 1024, 1024); t.needsUpdate = true; o.ready = true; }; img.src = `textures/${src}.jpg`; return o;
  };
  const g = mk(m.gauge, 'gauge'), info = mk(m.infotainment, 'infotainment'); let last = 0, key = '', plate;
  g.t.generateMipmaps = false; g.t.minFilter = THREE.LinearFilter; // redrawn often, so keep the upload small
  function draw(car) {
    const { x, img, t } = g, S = car.state, kmh = Math.round(car.speed * 3.6), blink = S.indicator !== 'none' && car.blinkT % 0.7 < 0.35;
    if (!plate) { // the still image with its digits painted out
      plate = document.createElement('canvas'); plate.width = plate.height = 1024; const p = plate.getContext('2d'); p.drawImage(img, 0, 0, 1024, 1024);
      p.fillStyle = p.shadowColor = '#060d15'; p.shadowBlur = 26; p.fillRect(108, 515, 104, 150); p.fillRect(842, 472, 50, 150);
    }
    x.drawImage(plate, 0, 340, 1024, 420, 0, 340, 1024, 420);
    x.textAlign = 'center'; x.fillStyle = '#fff'; x.font = '300 92px "Hanken Grotesk Variable", sans-serif'; x.fillText(kmh, 160, 596);
    x.fillStyle = '#8fa3b5'; x.font = '500 24px "Hanken Grotesk Variable", sans-serif'; x.fillText('km/h', 160, 634);
    x.font = '500 27px "Hanken Grotesk Variable", sans-serif';
    ['P', 'R', 'N', 'D'].forEach((l, i) => { const on = l === (S.reverse ? 'R' : S.drive ? 'D' : 'P'); x.fillStyle = on ? '#fff' : '#51606e'; x.fillText(l, 868, 516 + i * 32); });
    x.fillStyle = '#8fa3b5'; x.font = '500 22px "Hanken Grotesk Variable", sans-serif'; x.fillText((car.rpm / 1000).toFixed(1), 936, 556); x.fillText('x1000', 934, 580);
    const f = Math.min(1, car.rpm / 6500); x.lineWidth = 12; x.strokeStyle = f > 0.85 ? '#ff5a3c' : '#4db4ff'; x.beginPath(); x.ellipse(845, 555, 150, 158, 0, Math.PI * 0.42, Math.PI * (0.42 - 0.84 * f), true); x.stroke();
    x.fillStyle = blink ? '#3be477' : '#12351f';
    if (S.indicator !== 'right' && S.indicator !== 'none') tri(x, 330, 418, -1); if (S.indicator !== 'left' && S.indicator !== 'none') tri(x, 694, 418, 1);
    if (S.lights === 'high') { x.fillStyle = '#4d8dff'; x.fillRect(560, 408, 34, 16); }
    const open = Object.entries(car.act).some(([n, a]) => /door|trunk|hood/.test(n) && a.v > 0.02);
    if (open) { x.fillStyle = '#c8321f'; x.fillRect(386, 640, 252, 44); x.fillStyle = '#fff'; x.font = '600 25px "Hanken Grotesk Variable", sans-serif'; x.fillText('Door open', 512, 671); }
    t.needsUpdate = true;
  }
  const tri = (x, a, b, d) => { x.beginPath(); x.moveTo(a + d * 26, b); x.lineTo(a - d * 8, b - 20); x.lineTo(a - d * 8, b + 20); x.fill(); };
  return {
    update(car) {
      const k = car.lampLevel.screen ?? 0; m.gauge.emissiveIntensity = k * 1.5; m.infotainment.emissiveIntensity = k * 1.1;
      if (!g.ready || k < 0.01 || car.time - last < 0.09) return;
      const S = car.state, nk = [Math.round(car.speed * 3.6), Math.round(car.rpm / 40), S.indicator, car.blinkT % 0.7 < 0.35, S.lights, S.drive, S.reverse, Object.values(car.act).map((a) => a.v > 0.02)].join();
      if (nk === key) return; key = nk; last = car.time; draw(car);
    },
  };
}
