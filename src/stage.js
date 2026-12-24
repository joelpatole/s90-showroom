// Renderer, environments, reflective floor and post-processing.
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

export const INTERIOR_LAYER = 1;

export const ENVS = {
  studio: { name: 'Studio', dark: true, bg: '#1b1d21', floor: '#17191c', rough: 0.62, reflect: 0.5, blur: 1.1, env: 1, key: { color: '#fff4e6', i: 1.5, pos: [2.5, 7, 2.5] }, bloom: 0.12, exposure: 1.1, fade: [3.5, 13] },
  day: { name: 'Daylight', sky: { elevation: 38, azimuth: 145, mie: 0.003, rayleigh: 1.1, scale: 0.34 }, bg: '#aebdca', floor: '#3b3a39', rough: 0.95, reflect: 0.012, blur: 2.5, env: 0.72, key: { color: '#fff0d8', i: 4.4 }, bloom: 0.06, exposure: 0.8, fade: [22, 78], road: 1 },
  dusk: { name: 'Dusk', dark: true, sky: { elevation: 5, azimuth: 128, mie: 0.004, rayleigh: 1.7, scale: 0.95 }, bg: '#96677a', floor: '#2f3034', rough: 0.8, reflect: 0.1, blur: 2.4, env: 1, key: { color: '#ffb27a', i: 2.2, el: 14 }, bloom: 0.2, exposure: 1.1, fade: [20, 70], road: 1 },
  night: { name: 'Night', dark: true, bg: '#05070b', floor: '#141619', rough: 0.55, reflect: 0.6, blur: 1.6, env: 1.25, key: { color: '#a9c0ff', i: 0.6, pos: [5, 8, 4] }, bloom: 0.3, exposure: 1.25, fade: [9, 32], road: 0.7 },
};

const panel = (w, h, color, i, pos, look = [0, 0.6, 0]) => {
  const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(i), side: THREE.DoubleSide }));
  p.position.set(...pos); p.lookAt(...look); return p;
};
const shell = (top, mid, bottom) => {
  const g = new THREE.SphereGeometry(20, 32, 24), c = [], a = new THREE.Color(top), b = new THREE.Color(mid), d = new THREE.Color(bottom), t = new THREE.Color();
  for (let i = 0; i < g.attributes.position.count; i++) { const y = g.attributes.position.getY(i) / 20; t.copy(b).lerp(y > 0 ? a : d, Math.min(1, Math.abs(y) * 1.6)); c.push(t.r, t.g, t.b); }
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }));
};
function lightingRig(id) {
  const s = new THREE.Scene();
  if (id === 'studio') {
    s.add(shell('#1d1f23', '#131417', '#33353a'));
    s.add(panel(2.4, 7, '#fff8ef', 7, [0, 5, 0], [0, 0, 0.001]));           // overhead softbox
    s.add(panel(0.5, 7.5, '#eef4ff', 9, [4.6, 3.1, 0], [0, 0.8, 0]), panel(0.5, 7.5, '#eef4ff', 9, [-4.6, 3.1, 0], [0, 0.8, 0]));
    s.add(panel(9, 0.9, '#ffffff', 1.6, [7, 0.7, 0]), panel(9, 0.9, '#ffffff', 1.6, [-7, 0.7, 0]));
    s.add(panel(3.6, 1.1, '#fff2e0', 5, [0, 2.6, 7]), panel(3.6, 1.1, '#e4edff', 5, [0, 2.6, -7]));
  } else if (id === 'night') {
    s.add(shell('#111b33', '#26364d', '#15181e'));
    for (let i = 0; i < 6; i++) { const z = -9 + i * 3.6; s.add(panel(0.35, 1.7, '#ffc98a', 16, [5.5, 5.2, z], [0, 0, z]), panel(0.35, 1.7, '#cfe0ff', 11, [-5.5, 5.2, z], [0, 0, z])); }
    s.add(panel(5, 0.35, '#7fb2ff', 5, [-9, 1.4, 3]), panel(4, 0.3, '#ff8a5a', 4, [9, 1.2, -4]));
  }
  return s;
}

export class Stage {
  constructor(canvas) {
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.shadowMap.autoUpdate = false;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.1, 400);
    this.camera.layers.enable(INTERIOR_LAYER);
    this.pmrem = new THREE.PMREMGenerator(r);
    this.envCache = {};

    const key = (this.key = new THREE.DirectionalLight('#fff', 2));
    key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 5; key.shadow.bias = -0.0003; key.shadow.normalBias = 0.012;
    Object.assign(key.shadow.camera, { left: -3.6, right: 3.6, top: 3.6, bottom: -3.6, near: 1, far: 22 });
    this.scene.add(key, key.target);

    this.sky = new Sky(); this.sky.scale.setScalar(300); this.sky.visible = false; this.scene.add(this.sky);
    const u = this.sky.material.uniforms; if (u.cloudCoverage) u.cloudCoverage.value = 0.32;
    // the sky shader outputs very high values; scale it to sit with the other lights
    this.skyScale = { value: 0.5 }; this.skySat = { value: 1 };
    this.sky.material.uniforms.uScale = this.skyScale; this.sky.material.uniforms.uSat = this.skySat;
    this.sky.material.fragmentShader = 'uniform float uScale, uSat;\n' + this.sky.material.fragmentShader.replace(/gl_FragColor\s*=\s*vec4\(\s*([^;]+),\s*1\.0\s*\);/, 'gl_FragColor = vec4(min(mix(vec3(dot($1, vec3(.2126,.7152,.0722))), $1, uSat) * uScale, vec3(30.0)), 1.0);');

    this.softbox = new THREE.Group();
    const lit = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff8ef').multiplyScalar(2.2) });
    for (const x of [-1.05, 1.05]) { const t = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 6.4), lit); t.position.set(x, 4.4, 0); this.softbox.add(t); }
    for (const z of [-3.2, 3.2]) { const t = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.05, 0.16), lit); t.position.set(0, 4.4, z); this.softbox.add(t); }
    this.scene.add(this.softbox);

    this.#floor();
    this.composer = new EffectComposer(r, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }));
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.25, 0.5, 2.6);
    this.composer.addPass(this.bloom); this.composer.addPass(new OutputPass());
    this.maxDpr = Math.min(window.devicePixelRatio || 1, 1.5); this.dpr = Math.min(1, this.maxDpr);
    this.resize();
  }

  #floor() {
    const f = (this.floor = new Reflector(new THREE.CircleGeometry(80, 96), { textureWidth: 1024, textureHeight: 576, multisample: 0, clipBias: 0.001 }));
    const matrix = f.material.uniforms.textureMatrix.value, rt = f.getRenderTarget();
    rt.texture.generateMipmaps = true; rt.texture.minFilter = THREE.LinearMipmapLinearFilter;
    // rendered as a separate pass in render(): nesting it would make three.js re-resolve every material twice a frame
    const mirror = f.onBeforeRender; f.onBeforeRender = () => {}; this.reflect = () => mirror.call(f, this.renderer, this.scene, this.camera);
    f.material.dispose(); f.rotation.x = -Math.PI / 2; f.receiveShadow = true;
    f.getReflectionCamera(this.camera).layers.set(0); // the cabin is not visible in the floor
    const ao = new THREE.TextureLoader().load('textures/floor_ao.png', () => this.onchange?.());
    const U = (this.floorU = { tRefl: { value: rt.texture }, uTM: { value: matrix }, uRefl: { value: 0.5 }, uBlur: { value: 1 }, uFadeCol: { value: new THREE.Color() }, uFade: { value: new THREE.Vector2(6, 18) }, uScroll: { value: 0 }, uRoad: { value: 0 }, tAO: { value: ao }, uTail: { value: 0 } });
    const m = (f.material = new THREE.MeshStandardMaterial({ color: '#222', roughness: 0.6 }));
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, U);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform mat4 uTM; varying vec4 vR; varying vec3 vW;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvR = uTM * vec4(position,1.0); vW = (modelMatrix * vec4(position,1.0)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec4 vR; varying vec3 vW; uniform sampler2D tRefl, tAO; uniform float uRefl, uBlur, uScroll, uRoad, uTail; uniform vec3 uFadeCol; uniform vec2 uFade;
        float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
        float carAO(){ vec2 u = vec2(vW.x / 3.6 + .5, vW.z / 6.8 + .5); return (u.x < 0. || u.x > 1. || u.y < 0. || u.y > 1.) ? 1. : texture2D(tAO, u).r; }
        float gGrain;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec2 fp = vec2(vW.x, vW.z + uScroll); float fd = length(vViewPosition);
          float fine = mix(vn(fp * 210.) , .5, smoothstep(2., 9., fd)), mid = vn(fp * 26.), big = vn(fp * .7) * .6 + vn(fp * 2.3) * .4;
          gGrain = mix(big, fine * .6 + mid * .28 + big * .12, uRoad);
          diffuseColor.rgb *= mix(.94 + .12 * gGrain, .55 + .9 * gGrain, uRoad);
          float lane = smoothstep(.075, .065, abs(abs(vW.x) - 1.95)) * smoothstep(0., .03, abs(fract(fp.y / 7.) - .5) - .22);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.62), lane * uRoad * (.7 + .3 * mid));`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor * mix(1., .8 + .4 * gGrain, .3 + .7 * uRoad), .05, 1.);')
        .replace('#include <opaque_fragment>', `
          float cAO = carAO(); outgoingLight *= cAO;
          // light from the tail lamps, on the road only so it never tints the bodywork
          vec2 td = vec2(max(0., abs(vW.x) - .6), vW.z + 2.55); td.y *= td.y > 0. ? 2.6 : 1.;
          outgoingLight += vec3(1., .02, .01) * uTail * .16 * exp(-dot(td, td) * 1.1) * (.6 + .8 * gGrain);
          vec2 ruv = vR.xy / vR.w; vec3 rc = vec3(0.); float a0 = h21(gl_FragCoord.xy) * 6.283, tw = 0.;
          float bl = uBlur * mix(1., .75 + .5 * gGrain, .3 + .7 * uRoad);
          for (int i = 0; i < 10; i++) { float r = sqrt((float(i) + .5) / 10.), a = a0 + float(i) * 2.39996; float w = 1. - .5 * r;
            rc += min(textureLod(tRefl, ruv + vec2(cos(a), sin(a) * 1.8) * r * .0065 * bl, bl).rgb, vec3(6.)) * w; tw += w; }
          float nv = saturate(dot(normalize(vViewPosition), normal)); float fr = mix(.28, 1., pow(1. - nv, 3.));
          outgoingLight += rc / tw * uRefl * fr * mix(.55, 1., cAO);
          outgoingLight = mix(outgoingLight, uFadeCol, smoothstep(uFade.x, uFade.y, length(vW.xz)));
          #include <opaque_fragment>`);
    };
    this.scene.add(f);
  }

  setEnv(id) {
    const e = ENVS[id]; this.envId = id; const U = this.floorU;
    this.sky.visible = !!e.sky; this.softbox.visible = id === 'studio';
    const sun = new THREE.Vector3();
    if (e.sky) {
      const u = this.sky.material.uniforms;
      sun.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - e.sky.elevation), THREE.MathUtils.degToRad(e.sky.azimuth));
      u.sunPosition.value.copy(sun); u.mieCoefficient.value = e.sky.mie; u.rayleigh.value = e.sky.rayleigh; this.skyScale.value = e.sky.scale;
    }
    if (!this.envCache[id]) {
      let s;
      if (e.sky) {
        // capture the sky without the sun disc (the directional light adds it) over a plain ground
        s = new THREE.Scene(); const u = this.sky.material.uniforms; u.showSunDisc.value = 0; this.skySat.value = 0.45;
        const ground = new THREE.Mesh(new THREE.CircleGeometry(90, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(e.floor).lerp(new THREE.Color(e.bg), 0.3) })); ground.rotation.x = -Math.PI / 2; ground.position.y = -1;
        s.add(ground, this.sky); this.envCache[id] = this.pmrem.fromScene(s, 0, 0.1, 400).texture; this.scene.add(this.sky); u.showSunDisc.value = 1; this.skySat.value = 1;
      } else { s = lightingRig(id); this.envCache[id] = this.pmrem.fromScene(s, 0.01, 0.1, 60, { position: new THREE.Vector3(0, 0.8, 0) }).texture; }
    }
    this.scene.environment = this.envCache[id]; this.scene.environmentIntensity = e.env;
    this.scene.background = new THREE.Color(e.bg);
    if (e.sky) { if (e.key.el) sun.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - e.key.el), THREE.MathUtils.degToRad(e.sky.azimuth)); this.key.position.copy(sun).multiplyScalar(10); }
    else this.key.position.set(...e.key.pos);
    this.key.color.set(e.key.color); this.key.intensity = e.key.i;
    this.floor.material.color.set(e.floor); this.floor.material.roughness = e.rough;
    U.uRefl.value = e.reflect; U.uBlur.value = e.blur; U.uRoad.value = e.road ?? 0; U.uFade.value.set(...e.fade); U.uFadeCol.value.set(e.bg);
    this.bloom.strength = e.bloom; this.renderer.toneMappingExposure = e.exposure;
    this.renderer.shadowMap.needsUpdate = true;
  }

  isDark() { return !!ENVS[this.envId].dark; }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setPixelRatio(this.dpr); this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.dpr); this.composer.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }
  /** Keep the frame rate usable on integrated graphics by trading resolution. */
  adapt(ms) {
    this._ema = this._ema ? this._ema * 0.92 + ms * 0.08 : ms; this._n = (this._n || 0) + 1;
    if (this.locked || this._n < 45) return;
    let v = this.dpr;
    if (this._ema > 27) { v -= 0.15; if (this._raised) this.maxDpr = Math.max(0.7, v); } // the last step up was too much: do not try it again
    else if (this._ema < 18 && this._n > 150) v += 0.1; else return;
    v = THREE.MathUtils.clamp(v, Math.min(0.7, this.maxDpr), this.maxDpr); this._raised = v > this.dpr; this._n = 0;
    if (Math.abs(v - this.dpr) > 0.04) { this.dpr = v; this.resize(); this._ema = 0; }
  }
  render() {
    if (!this.skipReflection) {
      const sm = this.renderer.shadowMap, pending = sm.needsUpdate; sm.needsUpdate = false; // shadows belong to the main pass
      this.scene.updateMatrixWorld(); this.reflect(); sm.needsUpdate = pending;
    }
    this.composer.render();
  }
}
