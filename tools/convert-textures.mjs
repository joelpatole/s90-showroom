// Source PBR maps (4K, mostly 16-bit PNG) -> web-sized JPGs. Roughness/metalness are packed into one ORM map.
// usage: node tools/convert-textures.mjs <textures dir> [public/textures]
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const SRC = process.argv[2];
const OUT = process.argv[3] ?? 'public/textures';
fs.mkdirSync(OUT, { recursive: true });
sharp.concurrency(2);

const color = (src, name, size) => () =>
  sharp(path.join(SRC, src)).removeAlpha().toColourspace('srgb').resize(size, size, { fit: 'fill' })
    .jpeg({ quality: 90, chromaSubsampling: '4:4:4' }).toFile(path.join(OUT, name + '.jpg'));

async function raw(src, size, ch) {
  const img = sharp(path.join(SRC, src));
  const { depth } = await img.metadata();
  let p = img.removeAlpha().resize(size, size, { fit: 'fill', kernel: 'cubic' });
  if (depth === 'ushort') {
    // keep values linear: read as 16 bit and shift down ourselves
    const { data, info } = await p.toColourspace(ch === 1 ? 'grey16' : 'rgb16').raw({ depth: 'ushort' }).toBuffer({ resolveWithObject: true });
    const u16 = new Uint16Array(data.buffer, data.byteOffset, data.byteLength / 2);
    const out = Buffer.alloc(size * size * ch);
    for (let i = 0; i < size * size; i++) for (let c = 0; c < ch; c++) out[i * ch + c] = u16[i * info.channels + c] >> 8;
    return out;
  }
  const { data, info } = await p.raw().toBuffer({ resolveWithObject: true });
  if (info.channels === ch) return data;
  const out = Buffer.alloc(size * size * ch);
  for (let i = 0; i < size * size; i++) for (let c = 0; c < ch; c++) out[i * ch + c] = data[i * info.channels + Math.min(c, info.channels - 1)];
  return out;
}
const normal = (src, name, size) => async () =>
  sharp(await raw(src, size, 3), { raw: { width: size, height: size, channels: 3 } })
    .jpeg({ quality: 92, chromaSubsampling: '4:4:4' }).toFile(path.join(OUT, name + '_n.jpg'));
const orm = (rough, metal, name, size) => async () => {
  const [r, m] = await Promise.all([rough && raw(rough, size, 1), metal && raw(metal, size, 1)]);
  const out = Buffer.alloc(size * size * 3);
  for (let i = 0; i < size * size; i++) { out[i * 3] = 255; out[i * 3 + 1] = r ? r[i] : 255; out[i * 3 + 2] = m ? m[i] : 0; }
  return sharp(out, { raw: { width: size, height: size, channels: 3 } })
    .jpeg({ quality: 90, chromaSubsampling: '4:4:4' }).toFile(path.join(OUT, name + '_orm.jpg'));
};

const I = 'Interior/';
const set = (dir, file, name, variants, cs, ns, os_) => [
  ...Object.entries(variants).map(([k, f]) => color(`${dir}/${file}_Base_Color ${f}.png`, `${name}_${k}`, cs)),
  normal(`${dir}/${file}_Normal_OpenGL.png`, name, ns),
  orm(`${dir}/${file}_Roughness.png`, `${dir}/${file}_Metallic.png`, name, os_),
];
const four = { black: 'Black', blue: 'Blue', brown: 'Brown', tan: 'Tan' };
const jobs = [
  ...set(I + 'CenterConsole', 'CenterConsole', 'console', four, 2048, 2048, 1024),
  ...set(I + 'Dashboard', 'Dashboard', 'dash', { black: 'BlackBlue', brown: 'Brown', tan: 'Tan' }, 2048, 2048, 1024),
  ...set(I + 'DoorPanels/Front', 'DoorPanelFront', 'doorF', four, 2048, 2048, 1024),
  ...set(I + 'DoorPanels/Rear', 'DoorPanelRear', 'doorR', four, 1024, 2048, 1024),
  ...set(I + 'Seats/Front', 'Front_Seat', 'seatF', { ...four, black: 'black' }, 2048, 2048, 1024),
  ...set(I + 'Seats/Rear', 'Rear Seats', 'seatR', four, 1024, 2048, 1024),
  ...set(I + 'Shell', 'Shell', 'shell', { black: 'Black', brown: 'BlueBrown', tan: 'Tan' }, 2048, 2048, 1024),
  ...set(I + 'SteeringWheel', 'Steeringwheel', 'steer', { black: 'Black', tan: 'Tan' }, 2048, 2048, 1024),
  color(I + 'Other/GaugeCluster.png.png', 'gauge', 1024),
  color(I + 'Other/infotainmentscreen.jpg', 'infotainment', 1024),
  color('Lights/Headlight/Headlight Insides_Base_Color.jpg', 'headlight', 1024),
  normal('Lights/Headlight/Headlight Insides_Normal_OpenGL.jpg', 'headlight', 2048),
  orm('Lights/Headlight/Headlight Insides_Roughness.jpg', 'Lights/Headlight/Headlight Insides_Metallic.jpg', 'headlight', 1024),
  color('Lights/Taillight/Taillight_Base_Color.jpg', 'taillight', 1024),
  normal('Lights/Taillight/Taillight_Normal_OpenGL.jpg', 'taillight', 1024),
  orm('Lights/Taillight/Taillight_Roughness.jpg', 'Lights/Taillight/Taillight_Metallic.jpg', 'taillight', 1024),
  color('Lights/Taillight/taillight texture mask.jpg', 'tail_mask', 512),
  normal('Lights/Taillight/taillight texture normal.png', 'tail_glass', 512),
  normal('Lights/Headlight/GlassRunninglight_Normal_OpenGL.png', 'drl', 1024),
  normal('Lights/honeycomb_normalmap.png', 'honeycomb', 512),
  color('Wheel/Brakes/BrakediscAlbedo.png', 'disc', 1024),
  color('Wheel/Brakes/caliper_Base_Color.png', 'caliper', 1024),
  normal('Wheel/Brakes/caliper_Normal_OpenGL.png', 'caliper', 1024),
  orm('Wheel/Brakes/caliper_Roughness.png', 'Wheel/Brakes/caliper_Metallic.png', 'caliper', 512),
  color('Wheel/Rims/Rims_Base_Color.png', 'rim', 1024),
  normal('Wheel/Rims/Rims_Normal_OpenGL.png', 'rim', 2048),
  orm('Wheel/Rims/Rims_Roughness.png', 'Wheel/Rims/Rims_Metallic.png', 'rim', 1024),
  color('Wheel/Tires/Tire_Base_Color.png', 'tire', 1024),
  normal('Wheel/Tires/Tire_Normal_OpenGL.png', 'tire', 2048),
  orm('Wheel/Tires/Tire_Roughness.png', null, 'tire', 1024),
];
let i = 0, failed = 0;
await Promise.all(Array.from({ length: Math.min(5, os.cpus().length) }, async () => {
  while (i < jobs.length) { const j = i++; try { await jobs[j](); } catch (e) { failed++; console.error('job', j, e.message); } }
}));
const files = fs.readdirSync(OUT);
console.log(files.length, 'files', (files.reduce((s, f) => s + fs.statSync(path.join(OUT, f)).size, 0) / 1e6).toFixed(1), 'MB, failed', failed);
if (failed) process.exit(1);
