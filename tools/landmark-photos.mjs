// 為指定地標挑出「鏡頭朝向它」的 Mapillary 白天照片並下載縮圖 → data/raw/mapillary-photos/、data/pilot/landmarks.json
// 用法：node tools/landmark-photos.mjs 尚順購物中心 為恭紀念醫院 ...（名字對建物名或傳送點名）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BOX = { S: 24.674, W: 120.889, N: 24.712, E: 120.924 };
const lat0 = (BOX.S + BOX.N) / 2, lon0 = (BOX.W + BOX.E) / 2, MX = 111320 * Math.cos((lat0 * Math.PI) / 180), MZ = 110950;
const TOKEN = (fs.readFileSync(path.join(ROOT, '.env'), 'utf8').match(/^MAPILLARY_TOKEN=(.*)$/m) || [])[1]?.trim();
const world = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/world.json'), 'utf8'));
const imgs = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/raw/mapillary-images.json'), 'utf8'))
  .map(i => { const d = new Date(i.t + 8 * 3600e3); return { ...i, x: (i.lon - lon0) * MX, z: -(i.lat - lat0) * MZ, year: d.getUTCFullYear(), hour: d.getUTCHours() }; })
  .filter(i => i.hour >= 8 && i.hour < 17 && i.dir != null);
const cen = o => [o.reduce((t, p) => t + p[0], 0) / o.length, o.reduce((t, p) => t + p[1], 0) / o.length];
const dir = path.join(ROOT, 'data/raw/mapillary-photos'); fs.mkdirSync(dir, { recursive: true });
const out = [];
for (const name of process.argv.slice(2)) {
  const b = world.buildings.find(b => b.name === name), s = world.spots.find(s => s[0] === name), n = world.npcs.find(n => n.name === name);
  const pos = b ? cen(b.outline) : s ? [s[1], s[2]] : n ? [n.x, n.z] : null;
  if (!pos) { console.log(`找不到：${name}`); continue; }
  const size = b ? Math.sqrt(Math.abs(b.outline.reduce((t, p, k) => { const q = b.outline[(k + 1) % b.outline.length]; return t + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2) : 20;
  const scored = [];
  for (const i of imgs) {
    const dx = pos[0] - i.x, dz = pos[1] - i.z, d = Math.hypot(dx, dz);
    if (d < size * 0.6 + 12 || d > size * 0.6 + 110) continue;
    const bearing = (Math.atan2(dx, -dz) * 180 / Math.PI + 360) % 360, off = Math.abs(((bearing - i.dir + 540) % 360) - 180);
    if (off > 32) continue;
    scored.push({ i, d, off, score: (i.year - 2015) * 6 - off * 0.6 - Math.abs(d - (size * 0.6 + 45)) * 0.15 });
  }
  scored.sort((a, b) => b.score - a.score);
  const pick = []; for (const sc of scored) { if (pick.length >= 2) break; if (!pick.some(p => Math.hypot(p.i.x - sc.i.x, p.i.z - sc.i.z) < 25)) pick.push(sc); }
  const files = [];
  for (const { i, d, off } of pick) {
    const file = path.join(dir, `${i.id}.jpg`);
    if (!fs.existsSync(file)) {
      const meta = await (await fetch(`https://graph.mapillary.com/${i.id}?fields=thumb_1024_url`, { headers: { Authorization: `OAuth ${TOKEN}` } })).json();
      if (!meta.thumb_1024_url) continue;
      const buf = Buffer.from(await (await fetch(meta.thumb_1024_url)).arrayBuffer());
      if (buf[0] !== 0xff || buf[1] !== 0xd8) continue;
      fs.writeFileSync(file, buf);
    }
    files.push({ id: i.id, year: i.year, dist: Math.round(d), off: Math.round(off) });
  }
  out.push({ name, pos: pos.map(Math.round), now: b ? { kind: b.kind, floors: Math.round((b.top - 0.6) / 3.3), tint: b.tint, style: b.style } : null, photos: files });
  console.log(name, b ? `${b.kind} ${Math.round((b.top - 0.6) / 3.3)}F` : '(無輪廓)', '候選', scored.length, files.map(f => `${f.id}(${f.year},${f.dist}m)`).join(' '));
}
fs.mkdirSync(path.join(ROOT, 'data/pilot'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'data/pilot/landmarks.json'), JSON.stringify(out, null, 1));
