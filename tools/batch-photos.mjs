// 批次觀察的準備：挑出能涵蓋最多商家的 Mapillary 照片、下載縮圖、依地區分批 → data/pilot/batch-N.json
// 用法：node tools/batch-photos.mjs [批數=8] [每批張數=45]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NB = +(process.argv[2] || 8), PER = +(process.argv[3] || 45);
const BOX = { S: 24.674, W: 120.889, N: 24.712, E: 120.924 };
const lat0 = (BOX.S + BOX.N) / 2, lon0 = (BOX.W + BOX.E) / 2, MX = 111320 * Math.cos((lat0 * Math.PI) / 180), MZ = 110950;
const TOKEN = (fs.readFileSync(path.join(ROOT, '.env'), 'utf8').match(/^MAPILLARY_TOKEN=(.*)$/m) || [])[1]?.trim();
const world = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/world.json'), 'utf8'));
const npcs = world.npcs.filter(n => n.sign && !n.seen);
const G = 40, grid = new Map(), gk = (x, z) => Math.floor(x / G) * 100003 + Math.floor(z / G);
for (const n of npcs) { const k = gk(n.x, n.z); (grid.get(k) || grid.set(k, []).get(k)).push(n); }
const imgs = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/raw/mapillary-images.json'), 'utf8'))
  .map(i => { const d = new Date(i.t + 8 * 3600e3); return { ...i, x: (i.lon - lon0) * MX, z: -(i.lat - lat0) * MZ, year: d.getUTCFullYear(), hour: d.getUTCHours() }; })
  .filter(i => i.hour >= 8 && i.hour < 17 && i.dir != null && !i.pano && i.year >= 2018);
for (const i of imgs) {
  const rad = (i.dir * Math.PI) / 180, fx = Math.sin(rad), fz = -Math.cos(rad), rx = Math.cos(rad), rz = Math.sin(rad);
  i.see = [];
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const n of grid.get(gk(i.x + a * G, i.z + b * G)) || []) {
    const dx = n.sign[0] - i.x, dz = n.sign[1] - i.z, f = dx * fx + dz * fz, l = dx * rx + dz * rz;
    if (f > 4 && f < 38 && Math.abs(l) < 16 && Math.abs(l) / f < 1.2) i.see.push({ n, f: Math.round(f), l: Math.round(l) });
  }
}
const cover = new Map(), picked = [], pool = imgs.filter(i => i.see.length);
while (picked.length < NB * PER && pool.length) {
  let best = -1, bs = 0;
  for (let k = 0; k < pool.length; k++) {
    const i = pool[k]; let s = 0;
    for (const v of i.see) { const c = cover.get(v.n.id) || 0; s += c === 0 ? 1 : c === 1 ? 0.25 : 0; }
    s += (i.year - 2018) * 0.05;
    if (s > bs) { bs = s; best = k; }
  }
  if (best < 0 || bs < 1) break;
  const i = pool.splice(best, 1)[0]; picked.push(i);
  for (const v of i.see) cover.set(v.n.id, (cover.get(v.n.id) || 0) + 1);
}
picked.sort((a, b) => Math.floor(a.x / 400) - Math.floor(b.x / 400) || a.z - b.z);
const dir = path.join(ROOT, 'data/raw/mapillary-photos'); fs.mkdirSync(dir, { recursive: true });
let bytes = 0, ok = [];
const work = picked.slice(), run = async () => { while (work.length) {
  const i = work.shift(), file = path.join(dir, `${i.id}.jpg`);
  try {
    if (!fs.existsSync(file)) {
      const meta = await (await fetch(`https://graph.mapillary.com/${i.id}?fields=thumb_1024_url`, { headers: { Authorization: `OAuth ${TOKEN}` } })).json();
      if (!meta.thumb_1024_url) continue;
      const buf = Buffer.from(await (await fetch(meta.thumb_1024_url)).arrayBuffer());
      if (buf[0] !== 0xff || buf[1] !== 0xd8) continue;
      fs.writeFileSync(file, buf);
    }
    bytes += fs.statSync(file).size; i.file = file; ok.push(i);
  } catch { /* 略過 */ }
} };
await Promise.all([run(), run(), run(), run(), run(), run()]);
ok = picked.filter(i => i.file);
const per = Math.ceil(ok.length / NB);
for (let b = 0; b < NB; b++) {
  const part = ok.slice(b * per, (b + 1) * per).map(i => ({
    photo: i.id, file: i.file, year: i.year,
    left: i.see.filter(v => v.l < 0).sort((p, q) => p.f - q.f).map(v => ({ id: v.n.id, name: v.n.name, type: v.n.label, ahead: v.f })),
    right: i.see.filter(v => v.l >= 0).sort((p, q) => p.f - q.f).map(v => ({ id: v.n.id, name: v.n.name, type: v.n.label, ahead: v.f })),
  }));
  fs.writeFileSync(path.join(ROOT, `data/pilot/batch-${b}.json`), JSON.stringify(part, null, 1));
}
console.log(`挑出 ${ok.length} 張（${(bytes / 1048576).toFixed(1)} MB），分 ${NB} 批、每批約 ${per} 張｜可望涵蓋商家 ${cover.size} / ${npcs.length}（有牆可掛招牌且尚未觀察的）`);
