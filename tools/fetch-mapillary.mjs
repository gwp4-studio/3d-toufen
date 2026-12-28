// 抓範圍內所有 Mapillary 照片的中繼資料（不下載照片本身）→ data/raw/mapillary-images.json
// 需要專案根目錄 .env 的 MAPILLARY_TOKEN（用 tools/set-token.sh 寫入）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BOX = { S: 24.674, W: 120.889, N: 24.712, E: 120.924 };   // 與 build-world.mjs 相同
const FIELDS = 'id,captured_at,compass_angle,is_pano,camera_type,geometry,sequence,height,width';
const LIMIT = 2000;

const env = fs.readFileSync(path.join(ROOT, '.env'), 'utf8');
const TOKEN = (env.match(/^MAPILLARY_TOKEN=(.*)$/m) || [])[1]?.trim();
if (!TOKEN) { console.error('找不到 MAPILLARY_TOKEN，請先執行 tools/set-token.sh'); process.exit(1); }

const sleep = ms => new Promise(r => setTimeout(r, ms));
let calls = 0;

async function query(w, s, e, n) {
  const url = `https://graph.mapillary.com/images?bbox=${w},${s},${e},${n}&limit=${LIMIT}&fields=${FIELDS}`;
  for (let i = 0; i < 5; i++) {
    try {
      calls++;
      const r = await fetch(url, { headers: { Authorization: `OAuth ${TOKEN}` } });
      if (r.ok) return (await r.json()).data || [];
      if (r.status === 401 || r.status === 403) { console.error(`HTTP ${r.status}：token 無效`); process.exit(2); }
    } catch { /* 重試 */ }
    await sleep(800 * (i + 1));
  }
  throw new Error(`查詢失敗 ${w},${s},${e},${n}`);
}

const seen = new Map();
async function cell(w, s, e, n, depth = 0) {
  const rows = await query(w, s, e, n);
  if (rows.length >= LIMIT && depth < 6) {       // 滿了就四分
    const mx = (w + e) / 2, my = (s + n) / 2;
    await cell(w, s, mx, my, depth + 1); await cell(mx, s, e, my, depth + 1);
    await cell(w, my, mx, n, depth + 1); await cell(mx, my, e, n, depth + 1);
    return;
  }
  for (const d of rows) {
    const [lon, lat] = d.geometry.coordinates;
    seen.set(d.id, {
      id: d.id, lon: +lon.toFixed(7), lat: +lat.toFixed(7), t: d.captured_at,
      dir: d.compass_angle == null ? null : Math.round(d.compass_angle),
      pano: !!d.is_pano, seq: d.sequence, w: d.width, h: d.height,
    });
  }
}

const STEP = 0.0035;
const jobs = [];
for (let lat = BOX.S; lat < BOX.N - 1e-9; lat += STEP)
  for (let lon = BOX.W; lon < BOX.E - 1e-9; lon += STEP)
    jobs.push([+lon.toFixed(6), +lat.toFixed(6), +Math.min(lon + STEP, BOX.E).toFixed(6), +Math.min(lat + STEP, BOX.N).toFixed(6)]);

let done = 0;
const worker = async () => {
  while (jobs.length) {
    const j = jobs.shift();
    await cell(...j);
    done++;
    if (done % 20 === 0) console.log(`  ${done} 格完成，累計 ${seen.size} 張`);
  }
};
await Promise.all([worker(), worker(), worker(), worker()]);

const out = [...seen.values()].sort((a, b) => a.t - b.t);
const file = path.join(ROOT, 'data/raw/mapillary-images.json');
fs.writeFileSync(file, JSON.stringify(out));
console.log(`共 ${out.length} 張，${new Set(out.map(o => o.seq)).size} 段序列，API 呼叫 ${calls} 次 → ${path.relative(ROOT, file)}`);
