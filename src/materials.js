import * as THREE from 'three';

const loader = new THREE.TextureLoader().setPath('textures/');
const cache = new Map();
export let anisotropy = 8;

export function tex(name, srgb = false, repeat = false) {
  if (cache.has(name)) return cache.get(name);
  const t = loader.load(name + '.jpg');
  t.flipY = false; // UVs follow glTF (v points down)
  t.anisotropy = anisotropy;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  cache.set(name, t);
  return t;
}

/** how far each closure is open: door_fl, door_fr, door_rl, door_rr, trunk, hood (same order as the converter) */
export const openness = { value: [0, 0, 0, 0, 0, 0] };

/** Adds baked per-vertex occlusion, an indirect-light scale and optional extras to a standard/physical material. */
function patch(mat, { ibl = 1, flakes = false, glass = false } = {}) {
  mat.userData.ibl = { value: ibl };
  mat.onBeforeCompile = (s) => {
    s.uniforms.uIBL = mat.userData.ibl; s.uniforms.uOpen = openness;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aAO; uniform float uOpen[6]; varying float vAO; varying vec3 vObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nint cl = int(aAO.z * 255.0 + 0.5); vAO = mix(aAO.y, aAO.x, cl > 0 ? smoothstep(0.0, 0.4, uOpen[cl - 1]) : 0.0); vObj = (modelMatrix * vec4(position, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying float vAO; varying vec3 vObj; uniform float uIBL;
        vec3 hash33(vec3 p){ p = fract(p * vec3(.1031,.1030,.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }`)
      .replace('#include <aomap_fragment>', `
        float aoV = vAO;
        reflectedLight.indirectDiffuse *= computeMultiBounceOcclusion(aoV, material.diffuseContribution) * uIBL;
        float soV = computeSpecularOcclusion(saturate(dot(geometryNormal, geometryViewDir)), aoV, material.roughness);
        reflectedLight.indirectSpecular *= soV * uIBL;
        #ifdef USE_CLEARCOAT
          clearcoatSpecularIndirect *= computeSpecularOcclusion(saturate(dot(geometryClearcoatNormal, geometryViewDir)), aoV, material.clearcoatRoughness) * uIBL;
        #endif
        #ifdef USE_SHEEN
          sheenSpecularIndirect *= aoV * uIBL;
        #endif`);
    if (!glass) s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight = min(outgoingLight, totalEmissiveRadiance + vec3(5.0));\n#include <opaque_fragment>'); // tames pinpoint sun glints
    if (flakes) {
      // metallic flakes: tiny random tilts of the base coat normal, faded out before they can alias
      s.fragmentShader = s.fragmentShader.replace('#include <clearcoat_normal_fragment_begin>', `#include <clearcoat_normal_fragment_begin>
        { float d = length(vViewPosition); float k = 1.0 - smoothstep(1.2, 4.0, d);
          if (k > 0.0) normal = normalize(normal + (hash33(floor(vObj * 1400.0)) - 0.5) * 0.1 * k); }`);
    }
    if (glass) {
      // keep reflections at full strength however transparent the pane is
      s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `
        vec3 refl = totalSpecular;
        float fr = max(refl.r, max(refl.g, refl.b));
        gl_FragColor = vec4(totalDiffuse * diffuseColor.a + refl + totalEmissiveRadiance, saturate(diffuseColor.a + fr * 0.25));`);
    }
  };
  mat.customProgramCacheKey = () => `s90${+flakes}${+glass}`;
  if (glass) { mat.transparent = true; mat.depthWrite = false; mat.blending = THREE.CustomBlending; mat.blendSrc = THREE.OneFactor; mat.blendDst = THREE.OneMinusSrcAlphaFactor; }
  return mat;
}

const std = (p, o) => patch(new THREE.MeshStandardMaterial(p), o);
const phy = (p, o) => patch(new THREE.MeshPhysicalMaterial(p), o);
const glass = (color, opacity, extra = {}, o = {}) => patch(new THREE.MeshPhysicalMaterial({ color, opacity, roughness: 0.02, metalness: 0, specularIntensity: 1, ior: 1.52, ...extra }), { glass: true, ...o });
const pbr = (n, base, extra = {}, o) => std({ map: base && tex(base, true), normalMap: tex(n + '_n'), normalScale: new THREE.Vector2(1, -1), roughnessMap: tex(n + '_orm'), metalnessMap: tex(n + '_orm'), roughness: 1, metalness: 1, ...extra }, o);

export const PAINTS = [
  { id: 'denim', name: 'Denim Blue', color: '#0c2748', metal: 0.55 },
  { id: 'onyx', name: 'Onyx Black', color: '#050608', metal: 0.35 },
  { id: 'white', name: 'Crystal White', color: '#dcdedd', metal: 0.05 },
  { id: 'silver', name: 'Bright Silver', color: '#9ea3a7', metal: 0.75 },
  { id: 'platinum', name: 'Platinum Grey', color: '#3d4247', metal: 0.65 },
  { id: 'red', name: 'Fusion Red', color: '#5e0610', metal: 0.5 },
  { id: 'pine', name: 'Pine Grey', color: '#2b3a36', metal: 0.55 },
  { id: 'maple', name: 'Maple Brown', color: '#2c1a14', metal: 0.55 },
];
export const TRIMS = [
  { id: 'brown', name: 'Amber', color: '#a47b51' },
  { id: 'tan', name: 'Blond', color: '#cdbba3' },
  { id: 'black', name: 'Charcoal', color: '#1d1e20' },
  { id: 'blue', name: 'Slate', color: '#39424a' },
];
// Not every set ships in all four colours; these are the closest matches in the source textures.
const TRIM_MAP = {
  brown: { console: 'brown', dash: 'brown', doorF: 'brown', doorR: 'brown', seatF: 'brown', seatR: 'brown', shell: 'brown', steer: 'black' },
  tan: { console: 'tan', dash: 'tan', doorF: 'tan', doorR: 'tan', seatF: 'tan', seatR: 'tan', shell: 'tan', steer: 'tan' },
  black: { console: 'black', dash: 'black', doorF: 'black', doorR: 'black', seatF: 'black', seatR: 'black', shell: 'black', steer: 'black' },
  blue: { console: 'blue', dash: 'black', doorF: 'blue', doorR: 'blue', seatF: 'blue', seatR: 'blue', shell: 'brown', steer: 'black' },
};

export function createMaterials(maxAniso) {
  anisotropy = Math.min(8, maxAniso);
  const IN = 1.25; // stands in for light bouncing around the cabin
  const lamp = (color, base = '#222', extra = {}) => std({ color: base, emissive: color, emissiveIntensity: 0, roughness: 0.25, metalness: 0.1, ...extra });
  const redDiffuser = () => patch(new THREE.MeshPhysicalMaterial({ color: '#5a0408', emissive: '#ff0301', emissiveIntensity: 0, emissiveMap: tex('tail_mask', true, true), normalMap: tex('tail_glass_n', false, true), normalScale: new THREE.Vector2(0.5, -0.5), roughness: 0.2, opacity: 0.55, side: THREE.DoubleSide }), { glass: true });
  const chrome = (r = 0.06, c = '#e6e8ea') => std({ color: c, metalness: 1, roughness: r });
  const turn = () => patch(new THREE.MeshPhysicalMaterial({ color: '#6b3410', emissive: '#ff6a00', emissiveIntensity: 0, roughness: 0.2, opacity: 0.5 }), { glass: true });

  const m = {
    'Car Paint': phy({ color: PAINTS[0].color, metalness: 0.55, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.035 }, { flakes: true }),
    Chrome: chrome(), 'chrome.001': chrome(0.18), tailpipes: chrome(0.12), mirror: chrome(0.01, '#ffffff'),
    'Black Glossy': phy({ color: '#050505', roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.03 }),
    'Black Glass': std({ color: '#020202', roughness: 0.03 }),
    'yellow Glossy': std({ color: '#d9a400', roughness: 0.2 }), 'blue Glossy': std({ color: '#0a2a66', roughness: 0.15 }),
    rubber: std({ color: '#0b0b0b', roughness: 0.85 }), Plastic: std({ color: '#101113', roughness: 0.62 }), 'Plastic.001': std({ color: '#0c0d0e', roughness: 0.6 }),
    'Metal Black Rough': std({ color: '#101112', roughness: 0.5, metalness: 0.4 }),
    'Metal Rough': std({ color: '#b9bcc0', roughness: 0.3, metalness: 1 }), 'Metal Rough.001': std({ color: '#8f9296', roughness: 0.45, metalness: 1 }), 'metal_rough.002': std({ color: '#6f7276', roughness: 0.5, metalness: 1 }),
    null: std({ color: '#030303', roughness: 0.9 }), 'null.002': std({ color: '#050505', roughness: 0.9 }),

    'Rims.001': pbr('rim', 'rim'), 'Tire.001': pbr('tire', 'tire', { metalness: 0, metalnessMap: null, normalScale: new THREE.Vector2(1.2, -1.2) }),
    caliper: pbr('caliper', 'caliper'), 'disc.001': std({ map: tex('disc', true), metalness: 0.95, roughness: 0.36 }),

    Shell: pbr('shell', 'shell_brown', {}, { ibl: IN }), Dashboard: pbr('dash', 'dash_brown', {}, { ibl: IN }), CenterConsole: pbr('console', 'console_brown', {}, { ibl: IN }),
    DoorPanelFront: pbr('doorF', 'doorF_brown', {}, { ibl: IN }), DoorPanelRear: pbr('doorR', 'doorR_brown', {}, { ibl: IN }),
    'Front Seat': pbr('seatF', 'seatF_brown', {}, { ibl: IN }), 'Rear Seats': pbr('seatR', 'seatR_brown', {}, { ibl: IN }), Steeringwheel: pbr('steer', 'steer_black', {}, { ibl: IN }),
    crystal: phy({ color: '#e8eef2', roughness: 0.04, metalness: 0.1, emissive: '#ffe9cf', emissiveIntensity: 0.05, clearcoat: 1 }),
    pedals: std({ color: '#2a2c2e', roughness: 0.45, metalness: 0.6 }, { ibl: IN }),
    gauge: std({ color: '#000000', roughness: 0.35, emissive: '#ffffff', emissiveIntensity: 0 }, { ibl: 0.4 }),
    infotainment: std({ color: '#000000', roughness: 0.12, emissive: '#ffffff', emissiveIntensity: 0 }, { ibl: 0.4 }),
    gaugeGlass: glass('#000000', 0.05, {}, { ibl: 0.25 }),

    glass: glass('#0a1210', 0.3), glassRoof: glass('#040606', 0.72),
    headLens: glass('#ffffff', 0.02, { side: THREE.FrontSide }), fogLens: glass('#ffffff', 0.03), lensClear: glass('#1a0204', 0.12),
    turnLensL: glass('#ffffff', 0.08), turnLensR: glass('#ffffff', 0.08), tailGlass: glass('#7a0308', 0.5), 'heaxagon glass': glass('#d8d8d8', 0.12, { normalMap: tex('honeycomb_n', false, true), roughness: 0.1 }),

    'Headlight Insides': pbr('headlight', 'headlight'), Taillight: pbr('taillight', 'taillight'),
    drl: phy({ color: '#dfe4e8', roughness: 0.22, normalMap: tex('drl_n'), normalScale: new THREE.Vector2(1, -1), emissive: '#eef5ff', emissiveIntensity: 0 }),
    drlReflector: pbr('headlight', 'headlight', { emissive: '#eef5ff', emissiveIntensity: 0 }),
    headEmitter: pbr('headlight', 'headlight', { emissive: '#e9f2ff', emissiveIntensity: 0 }),
    lowBeam1: pbr('headlight', 'headlight', { emissive: '#e9f2ff', emissiveIntensity: 0 }),
    lowBeam2: pbr('headlight', 'headlight', { emissive: '#e9f2ff', emissiveIntensity: 0 }),
    highBeam: pbr('headlight', 'headlight', { emissive: '#e4efff', emissiveIntensity: 0 }),
    fogReflector: std({ color: '#dfe2e5', metalness: 1, roughness: 0.15, emissive: '#fff1dc', emissiveIntensity: 0 }),
    fogBulb: std({ color: '#ccd0d4', metalness: 0.6, roughness: 0.3, emissive: '#fff1dc', emissiveIntensity: 0 }),
    tailLamp: lamp('#ff0301', '#3a0406'), tailLampUpper: lamp('#ff0301', '#3a0406'), tailLampTrunk: lamp('#ff0301', '#3a0406'),
    tailDiff: redDiffuser(), tailDiffUpper: redDiffuser(), tailDiffTrunk: redDiffuser(),
    reverse: patch(new THREE.MeshPhysicalMaterial({ color: '#d5dadd', roughness: 0.25, opacity: 0.35, emissive: '#f4f8ff', emissiveIntensity: 0 }), { glass: true }),
    turnL: turn(), turnR: turn(),
    turnReflectorL: std({ color: '#9a9da0', metalness: 1, roughness: 0.3, emissive: '#ff6a00', emissiveIntensity: 0 }), turnReflectorR: std({ color: '#9a9da0', metalness: 1, roughness: 0.3, emissive: '#ff6a00', emissiveIntensity: 0 }),

    bootCarpet: std({ color: '#3b3d41', roughness: 0.97 }, { ibl: 1.9 }), hoodPad: std({ color: '#34363a', roughness: 0.96 }, { ibl: 2 }), bootPad: std({ color: '#34363a', roughness: 0.96 }, { ibl: 2 }), bootMetal: std({ color: '#a9adb1', metalness: 1, roughness: 0.3 }),
    engineBlack: std({ color: '#131416', roughness: 0.55 }), engineCover: phy({ color: '#1b1d20', roughness: 0.42, clearcoat: 0.3, clearcoatRoughness: 0.3 }),
    engineMetal: std({ color: '#a5a9ad', metalness: 1, roughness: 0.42 }), engineAccent: std({ color: '#c9ccd0', metalness: 0.9, roughness: 0.3 }), engineOrange: std({ color: '#c64a08', roughness: 0.5 }), engineYellow: std({ color: '#d9a406', roughness: 0.5 }), engineFluid: std({ color: '#c8cdc8', roughness: 0.4 }),
  };
  for (const [k, v] of Object.entries(m)) v.name = k;
  return m;
}

export function setPaint(m, id) {
  const p = PAINTS.find((x) => x.id === id); m['Car Paint'].color.set(p.color); m['Car Paint'].metalness = p.metal;
}
const SETS = { console: 'CenterConsole', dash: 'Dashboard', doorF: 'DoorPanelFront', doorR: 'DoorPanelRear', seatF: 'Front Seat', seatR: 'Rear Seats', shell: 'Shell', steer: 'Steeringwheel' };
export async function setTrim(m, id) {
  const next = Object.entries(TRIM_MAP[id]).map(([k, v]) => [SETS[k], `${k}_${v}`]);
  await Promise.all(next.map(async ([key, name]) => {
    if (cache.has(name)) return;
    const t = await loader.loadAsync(name + '.jpg');
    t.flipY = false; t.anisotropy = anisotropy; t.colorSpace = THREE.SRGBColorSpace; cache.set(name, t);
  }));
  for (const [key, name] of next) {
    const old = m[key].map; if (old === cache.get(name)) continue;
    m[key].map = cache.get(name);
    old?.dispose(); // frees GPU memory only; it re-uploads if chosen again
  }
}
