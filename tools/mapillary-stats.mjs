// 統計 Mapillary 照片對 world 道路與建物的覆蓋 → 印出摘要，並寫 data/mapillary-coverage.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BOX = { S: 24.674, W: 120.889, N: 24.712, E: 120.924 };
const lat0 = (BOX.S + BOX.N) / 2, lon0 = (BOX.W + BOX.E) / 2;
const MX = 111320 * Math.cos((lat0 * Math.PI) / 180), MZ = 110950;
const proj = (lat, lon) => [(lon - lon0) * MX, -(lat - lat0) * MZ];

const world = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/world.json'), 'utf8'));
const imgs = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/raw/mapillary-images.json'), 'utf8'))
  .map(i => { const [x, z] = proj(i.lat, i.lon); const d = new Date(i.t + 8 * 3600e3); return { ...i, x, z, year: d.getUTCFullYear(), hour: d.getUTCHours() }; });

const pct = (a, b) => b ? (100 * a / b).toFixed(1) + '%' : '-';
const tally = (arr, f) => { const m = {}; for (const a of arr) { const k = f(a); m[k] = (m[k] || 0) + 1; } return m; };

// 白天定義：07–17 時（台灣時間）
const day = i => i.hour >= 7 && i.hour < 17;
const usable = imgs.filter(day);

// 空間格（20 m）
const C = 20, key = (x, z) => Math.floor(x / C) * 100003 + Math.floor(z / C);
const index = list => { const g = new Map(); for (const i of list) { const k = key(i.x, i.z); (g.get(k) || g.set(k, []).get(k)).push(i); } return g; };
const near = (g, x, z, r) => {
  const out = [], n = Math.ceil(r / C);
  for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) {
    const c = g.get(key(x + a * C, z + b * C)); if (!c) continue;
    for (const i of c) if ((i.x - x) ** 2 + (i.z - z) ** 2 <= r * r) out.push(i);
  }
  return out;
};
const gAll = index(imgs), gDay = index(usable);

// 道路覆蓋：每 10 m 取樣，12 m 內有照片算有
const road = {};
const samples = [];
for (const r of world.roads) {
  if (r.kind === 'zebra' || r.kind === 'walk') continue;
  const s = road[r.kind] ||= { len: 0, any: 0, day: 0 };
  for (let i = 1; i < r.pts.length; i++) {
    const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / 10));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t, w = L / n;
      const a = near(gAll, x, z, 12).length > 0, d = near(gDay, x, z, 12).length > 0;
      s.len += w; if (a) s.any += w; if (d) s.day += w;
      samples.push([Math.round(x), Math.round(z), d ? 2 : a ? 1 : 0]);
    }
  }
}

// 建物覆蓋：外框中心 35 m 內有白天照片
let bAll = 0, bDay = 0, bReal = 0, bRealDay = 0;
for (const b of world.buildings) {
  const o = b.o || b.outline || b.pts; if (!o) continue;
  let x = 0, z = 0; for (const p of o) { x += p[0]; z += p[1]; } x /= o.length; z /= o.length;
  const hit = near(gDay, x, z, 35).length > 0, real = !b.gen && b.src !== 'gen' && b.src !== 'fill';
  bAll++; if (hit) bDay++; if (real) { bReal++; if (hit) bRealDay++; }
}
// 商家覆蓋
let nAll = 0, nDay = 0;
for (const n of world.npcs) { nAll++; if (near(gDay, n.x, n.z, 30).length > 0) nDay++; }

console.log(`照片 ${imgs.length} 張｜序列 ${new Set(imgs.map(i => i.seq)).size}｜全景 ${imgs.filter(i => i.pano).length}｜白天(07–17) ${usable.length}（${pct(usable.length, imgs.length)}）`);
console.log('年份：', JSON.stringify(tally(imgs, i => i.year)));
console.log('白天照片年份：', JSON.stringify(tally(usable, i => i.year)));
console.log('解析度（寬）：', JSON.stringify(tally(imgs, i => i.w >= 3800 ? '≥4K' : i.w >= 1900 ? '2K–4K' : '<2K')));
console.log('\n道路覆蓋（12 m 內有照片）：');
let TL = 0, TA = 0, TD = 0;
for (const [k, s] of Object.entries(road)) { console.log(`  ${k.padEnd(9)} ${(s.len / 1000).toFixed(1).padStart(6)} km｜任何照片 ${pct(s.any, s.len).padStart(6)}｜白天照片 ${pct(s.day, s.len).padStart(6)}`); if (k !== 'motorway') { TL += s.len; TA += s.any; TD += s.day; } }
console.log(`  合計（不含國道）${(TL / 1000).toFixed(1)} km｜任何照片 ${pct(TA, TL)}｜白天照片 ${pct(TD, TL)}`);
console.log(`\n建物 35 m 內有白天照片：${bDay}/${bAll}（${pct(bDay, bAll)}）`);
console.log(`商家 NPC 30 m 內有白天照片：${nDay}/${nAll}（${pct(nDay, nAll)}）`);

fs.writeFileSync(path.join(ROOT, 'data/mapillary-coverage.json'), JSON.stringify({ bounds: world.bounds, samples }));
