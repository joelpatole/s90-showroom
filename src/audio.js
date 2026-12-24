// Every sound is synthesised, so there are no audio files to ship.
export class CarAudio {
  muted = false;
  #ctx() {
    if (this.c) { if (this.c.state === 'suspended') this.c.resume(); return this.c; }
    const c = (this.c = new (window.AudioContext || window.webkitAudioContext)());
    this.out = c.createGain(); this.out.gain.value = this.muted ? 0 : 0.8; const comp = c.createDynamicsCompressor(); this.out.connect(comp).connect(c.destination);
    const n = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; this.noise = n;
    return c;
  }
  setMuted(m) { this.muted = m; if (this.c) this.out.gain.setTargetAtTime(m ? 0 : 0.8, this.c.currentTime, 0.03); }
  /** sound follows the camera: outside, muffled in the cabin */
  setInside(i) { this.inside = i; if (this.eng) this.eng.lp.frequency.setTargetAtTime(i ? 420 : 1500, this.c.currentTime, 0.15); }
  #burst({ dur, f, q = 1, type = 'lowpass', gain = 0.5, f2, delay = 0 }) {
    const c = this.#ctx(), t = c.currentTime + delay, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; s.loop = true; b.type = type; b.Q.value = q; b.frequency.setValueAtTime(f, t); if (f2) b.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0008, t + dur); s.connect(b).connect(g).connect(this.out); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  #tone({ f, f2, dur, type = 'sine', gain = 0.3, delay = 0, hold }) {
    const c = this.#ctx(), t = c.currentTime + delay, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.008); if (hold) g.gain.setValueAtTime(gain, t + dur - 0.06); g.gain.exponentialRampToValueAtTime(0.0008, t + dur); o.connect(g).connect(this.out); o.start(t); o.stop(t + dur + 0.05);
  }
  latch() { this.#burst({ dur: 0.05, f: 2400, type: 'bandpass', gain: 0.35 }); this.#burst({ dur: 0.09, f: 700, gain: 0.25, delay: 0.04 }); }
  thunk(k = 1) { this.#tone({ f: 105, f2: 42, dur: 0.2, gain: 0.7 * k }); this.#burst({ dur: 0.13, f: 520, f2: 120, gain: 0.7 * k }); this.#burst({ dur: 0.03, f: 1900, type: 'bandpass', gain: 0.22 }); }
  motor(d) { this.#tone({ f: 128, f2: 118, dur: d, type: 'sawtooth', gain: 0.022, hold: true }); this.#burst({ dur: d, f: 640, type: 'bandpass', q: 3, gain: 0.05 }); }
  click() { this.#burst({ dur: 0.025, f: 3000, type: 'bandpass', gain: 0.22 }); }
  tick(on) { this.#tone({ f: on ? 1350 : 1020, dur: 0.028, type: 'triangle', gain: 0.1 }); }
  wipe() { this.#burst({ dur: 0.5, f: 900, f2: 420, type: 'bandpass', gain: 0.05 }); }
  horn(on) {
    const c = this.#ctx();
    if (on && !this.h) { const g = c.createGain(); g.gain.setValueAtTime(0, c.currentTime); g.gain.linearRampToValueAtTime(0.16, c.currentTime + 0.02); const lp = c.createBiquadFilter(); lp.frequency.value = 2400; lp.connect(g).connect(this.out); const os = [415, 522].map((f) => { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.connect(lp); o.start(); return o; }); this.h = { g, os }; }
    else if (!on && this.h) { this.h.g.gain.setTargetAtTime(0, c.currentTime, 0.02); this.h.os.forEach((o) => o.stop(c.currentTime + 0.2)); this.h = null; }
  }
  start() {
    const c = this.#ctx();
    for (let i = 0; i < 7; i++) this.#burst({ dur: 0.1, f: 520 + (i % 2) * 90, type: 'bandpass', q: 2.5, gain: 0.32, delay: i * 0.105 });
    this.#tone({ f: 92, f2: 128, dur: 0.75, type: 'sawtooth', gain: 0.05, hold: true });
    if (this.eng) return;
    // four-cylinder: firing order gives a strong 2nd order, plus half orders for roughness
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = this.inside ? 420 : 1500; lp.Q.value = 0.6; const g = c.createGain(); g.gain.value = 0;
    const sh = c.createWaveShaper(), cv = new Float32Array(257); for (let i = 0; i < 257; i++) cv[i] = Math.tanh(((i - 128) / 128) * 2.4); sh.curve = cv; sh.connect(lp).connect(g).connect(this.out);
    const os = [[0.5, 0.18, 'triangle'], [1, 0.2, 'triangle'], [2, 0.42, 'sawtooth'], [4, 0.16, 'sawtooth'], [6, 0.06, 'square']].map(([k, a, type]) => { const o = c.createOscillator(), og = c.createGain(); o.type = type; og.gain.value = a; o.frequency.value = 4 * k; o.connect(og).connect(sh); o.start(); return { o, k }; });
    const n = c.createBufferSource(); n.buffer = this.noise; n.loop = true; const nb = c.createBiquadFilter(); nb.type = 'bandpass'; nb.frequency.value = 900; nb.Q.value = 0.5; const ng = c.createGain(); ng.gain.value = 0; n.connect(nb).connect(ng).connect(this.out); n.start();
    this.eng = { os, g, lp, n, nb, ng };
  }
  stop() { this.#burst({ dur: 0.28, f: 260, f2: 70, gain: 0.3 }); }
  engine(rpm, throttle, speed) {
    const e = this.eng; if (!e) return; const t = this.c.currentTime, f = Math.max(rpm, 30) / 60;
    e.os.forEach(({ o, k }) => o.frequency.setTargetAtTime(f * k, t, 0.02));
    const level = rpm < 60 ? 0 : Math.min(1, rpm / 700) * (0.13 + throttle * 0.16 + Math.min(rpm / 6500, 1) * 0.1);
    e.g.gain.setTargetAtTime(level, t, 0.04); e.nb.frequency.setTargetAtTime(500 + rpm * 0.35 + speed * 20, t, 0.05); e.ng.gain.setTargetAtTime(rpm < 60 ? 0 : 0.012 + throttle * 0.03 + speed * 0.0022, t, 0.05);
  }
}
