// 試驗：挑一段街道上的 Mapillary 照片，下載縮圖，並算出每張照片左右兩側看得到哪些建物與商家
// 用法：node tools/pilot-photos.mjs [中心x] [中心z] [半徑m] [張數上限]
// 輸出：data/raw/mapillary-photos/<id>.jpg（CC BY-SA，Mapillary 貢獻者）、data/pilot/context.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [CX, CZ, RAD, MAX] = [339.5, 753.6, 150, 40].map((d, i) => process.argv[2 + i] ? +process.argv[2 + i] : d);
const BOX = { S: 24.674, W: 120.889, N: 24.712, E: 120.924 };
const lat0 = (BOX.S + BOX.N) / 2, lon0 = (BOX.W + BOX.E) / 2, MX = 111320 * Math.cos((lat0 * Math.PI) / 180), MZ = 110950;

const TOKEN = (fs.readFileSync(path.join(ROOT, '.env'), 'utf8').match(/^MAPILLARY_TOKEN=(.*)$/m) || [])[1]?.trim();
if (!TOKEN) { console.error('找不到 MAPILLARY_TOKEN'); process.exit(1); }

const world = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/world.json'), 'utf8'));
const imgs = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/raw/mapillary-images.json'), 'utf8'))
  .map(i => { const d = new Date(i.t + 8 * 3600e3); return { ...i, x: (i.lon - lon0) * MX, z: -(i.lat - lat0) * MZ, year: d.getUTCFullYear(), hour: d.getUTCHours() }; })
  .filter(i => i.hour >= 8 && i.hour < 17 && i.dir != null && Math.hypot(i.x - CX, i.z - CZ) < RAD);

// 新的、解析度高的優先；同方向 14 m 內不重複挑
imgs.sort((a, b) => b.year - a.year || b.w - a.w || a.t - b.t);
const picked = [];
for (const i of imgs) {
  if (picked.length >= MAX) break;
  const dup = picked.some(p => Math.hypot(p.x - i.x, p.z - i.z) < 14 && Math.abs(((p.dir - i.dir + 540) % 360) - 180) < 60);
  if (!dup) picked.push(i);
}

const cen = o => [o.reduce((t, p) => t + p[0], 0) / o.length, o.reduce((t, p) => t + p[1], 0) / o.length];
const blds = world.buildings.map((b, idx) => { const [x, z] = cen(b.outline); return { idx, x, z, b }; }).filter(b => Math.hypot(b.x - CX, b.z - CZ) < RAD + 80);
const npcs = world.npcs.filter(n => Math.hypot(n.x - CX, n.z - CZ) < RAD + 80);
const key = b => `${Math.round(b.x)},${Math.round(b.z)}`;
const npcOf = b => npcs.filter(n => n.sign && Math.hypot(n.sign[0] - b.x, n.sign[1] - b.z) < 14).map(n => n.name);

const dir = path.join(ROOT, 'data/raw/mapillary-photos');
fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(path.join(ROOT, 'data/pilot'), { recursive: true });

const context = [];
let bytes = 0;
for (const i of picked) {
  const file = path.join(dir, `${i.id}.jpg`);
  if (!fs.existsSync(file)) {
    const meta = await (await fetch(`https://graph.mapillary.com/${i.id}?fields=thumb_1024_url`, { headers: { Authorization: `OAuth ${TOKEN}` } })).json();
    if (!meta.thumb_1024_url) { console.log('  略過（沒有縮圖）', i.id); continue; }
    const buf = Buffer.from(await (await fetch(meta.thumb_1024_url)).arrayBuffer());
    if (buf[0] !== 0xff || buf[1] !== 0xd8) { console.log('  略過（不是 JPEG）', i.id); continue; }
    fs.writeFileSync(file, buf);
  }
  bytes += fs.statSync(file).size;
  // 指南針角度：0 = 北、順時針；世界座標 X 東、Z 南
  const rad = (i.dir * Math.PI) / 180, fx = Math.sin(rad), fz = -Math.cos(rad), rx = Math.cos(rad), rz = Math.sin(rad);
  const side = { left: [], right: [] };
  for (const b of blds) {
    const dx = b.x - i.x, dz = b.z - i.z, f = dx * fx + dz * fz, l = dx * rx + dz * rz;
    if (f < 2 || f > 70 || Math.abs(l) > 32 || Math.abs(l) / f > 1.1) continue;
    side[l < 0 ? 'left' : 'right'].push({ key: key(b), ahead: Math.round(f), off: Math.round(Math.abs(l)), floorsNow: Math.round((b.b.top - 0.6) / 3.3), src: b.b.src, shops: npcOf(b) });
  }
  side.left.sort((a, b) => a.ahead - b.ahead); side.right.sort((a, b) => a.ahead - b.ahead);
  context.push({ id: i.id, year: i.year, dir: i.dir, x: Math.round(i.x), z: Math.round(i.z), ...side });
}
fs.writeFileSync(path.join(ROOT, 'data/pilot/context.json'), JSON.stringify(context, null, 1));
console.log(`照片 ${context.length} 張，共 ${(bytes / 1048576).toFixed(1)} MB｜年份 ${JSON.stringify(context.reduce((m, c) => (m[c.year] = (m[c.year] || 0) + 1, m), {}))}`);
console.log(`範圍內建物 ${blds.filter(b => Math.hypot(b.x - CX, b.z - CZ) < RAD).length} 棟、商家 ${npcs.filter(n => Math.hypot(n.x - CX, n.z - CZ) < RAD).length} 家`);
