// 抓範圍內的地形高程 → data/raw/dem.json（世界座標上的規則網格，單位公尺）
// 來源：Mapzen / AWS Terrain Tiles（terrarium 編碼，公開資料集，主要為 SRTM 約 30 m 解析度）
// 高程 = R*256 + G + B/256 - 32768
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BOX = { S: 24.674, W: 120.889, N: 24.712, E: 120.924 };   // 與 build-world.mjs 相同
const lat0 = (BOX.S + BOX.N) / 2, lon0 = (BOX.W + BOX.E) / 2, MX = 111320 * Math.cos((lat0 * Math.PI) / 180), MZ = 110950;
const Z = 13, STEP = 20;

// 最小的 PNG 解碼（8 位元 RGB/RGBA、非交錯），省得裝套件
function png(buf) {
  let p = 8, w = 0, h = 0, ch = 3; const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString('ascii', p + 4, p + 8), data = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); ch = data[9] === 6 ? 4 : data[9] === 2 ? 3 : 0; if (data[8] !== 8 || !ch || data[12]) throw new Error('不支援的 PNG 格式'); }
    if (type === 'IDAT') idat.push(data);
    p += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat)), bpl = w * ch, out = Buffer.alloc(h * bpl);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (bpl + 1)], row = raw.subarray(y * (bpl + 1) + 1, (y + 1) * (bpl + 1));
    for (let x = 0; x < bpl; x++) {
      const a = x >= ch ? out[y * bpl + x - ch] : 0, b = y ? out[(y - 1) * bpl + x] : 0, c = x >= ch && y ? out[(y - 1) * bpl + x - ch] : 0;
      let v = row[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[y * bpl + x] = v & 255;
    }
  }
  return { w, h, ch, px: out };
}

const tx = lon => ((lon + 180) / 360) * 2 ** Z;
const ty = lat => ((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** Z;
const dir = path.join(ROOT, 'data/raw/dem-tiles');
fs.mkdirSync(dir, { recursive: true });
const tiles = new Map();
for (let x = Math.floor(tx(BOX.W - 0.002)); x <= Math.floor(tx(BOX.E + 0.002)); x++)
  for (let y = Math.floor(ty(BOX.N + 0.002)); y <= Math.floor(ty(BOX.S - 0.002)); y++) {
    const file = path.join(dir, `${Z}-${x}-${y}.png`);
    if (!fs.existsSync(file)) {
      const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${x}/${y}.png`);
      if (!r.ok) throw new Error(`下載失敗 ${Z}/${x}/${y}：HTTP ${r.status}`);
      fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
    }
    tiles.set(`${x},${y}`, png(fs.readFileSync(file)));
  }

const elev = (lat, lon) => {
  const fx = tx(lon), fy = ty(lat), X = Math.floor(fx), Y = Math.floor(fy), t = tiles.get(`${X},${Y}`);
  const u = Math.min(t.w - 1, Math.floor((fx - X) * t.w)), v = Math.min(t.h - 1, Math.floor((fy - Y) * t.h)), i = (v * t.w + u) * t.ch;
  return t.px[i] * 256 + t.px[i + 1] + t.px[i + 2] / 256 - 32768;
};

const HX = ((BOX.E - BOX.W) / 2) * MX, HZ = ((BOX.N - BOX.S) / 2) * MZ;
const x0 = -Math.ceil(HX / STEP) * STEP - STEP, z0 = -Math.ceil(HZ / STEP) * STEP - STEP;
const nx = Math.round((-x0 * 2) / STEP) + 1, nz = Math.round((-z0 * 2) / STEP) + 1;
const h = [];
for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) h.push(elev(lat0 - (z0 + j * STEP) / MZ, lon0 + (x0 + i * STEP) / MX));
const sorted = [...h].sort((a, b) => a - b);
fs.writeFileSync(path.join(ROOT, 'data/raw/dem.json'), JSON.stringify({ source: 'AWS Terrain Tiles (terrarium), z' + Z, x0, z0, step: STEP, nx, nz, h: h.map(v => Math.round(v * 10) / 10) }));
console.log(`圖磚 ${tiles.size} 張｜網格 ${nx}×${nz}（每 ${STEP} m）｜高程 最低 ${sorted[0].toFixed(1)}、中位 ${sorted[sorted.length >> 1].toFixed(1)}、最高 ${sorted.at(-1).toFixed(1)} m`);
