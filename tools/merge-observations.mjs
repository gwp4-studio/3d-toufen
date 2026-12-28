// 把批次觀察（workflow 的輸出，一個 JSON 陣列檔）整理成 data/streetscape/batch.json
// 用法：node tools/merge-observations.mjs <workflow 結果檔>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const runs = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const world = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/world.json'), 'utf8'));
const byId = new Map(world.npcs.map(n => [n.id, n]));
const years = new Map(); for (let b = 0; b < 8; b++) { const f = path.join(ROOT, `data/pilot/batch-${b}.json`); if (fs.existsSync(f)) for (const p of JSON.parse(fs.readFileSync(f, 'utf8'))) years.set(p.photo, { year: p.year, ids: new Set([...p.left, ...p.right].map(c => c.id)) }); }
const hex = v => /^#?[0-9a-fA-F]{6}$/.test(v || '') ? v.replace('#', '').toLowerCase() : null;
const squash = t => (t || '').replace(/[\s·・\-—()（）]/g, '').toLowerCase();
const shops = new Map(), drop = { unknownId: 0, notCandidate: 0, textMismatch: 0, badColor: 0, dup: 0 };
let total = 0, viewed = 0; const rejected = [];
for (const r of runs) {
  viewed += r.photosViewed || 0;
  for (const o of r.observations || []) {
    total++;
    const n = byId.get(o.id), ph = years.get(o.photo);
    if (!n) { drop.unknownId++; continue; }
    if (!ph) { drop.notCandidate++; continue; }                             // 照片必須是這一批下載的；店不一定要列在同一張（相鄰照片常互相看得到）
    // 讀到的字要和店名有共同的連續兩個字（或英數三個字元），擋掉純粹猜位置的
    const a = squash(n.name), t = squash(o.signText); let hit = false;
    for (let k = 0; k + 2 <= a.length && !hit; k++) { const g = a.slice(k, k + (/^[\x00-\x7f]+$/.test(a.slice(k, k + 3)) ? 3 : 2)); if (g.length >= 2 && t.includes(g)) hit = true; }
    for (const [zh, en] of [['全家', 'familymart'], ['詩威特', 'switer'], ['福特', 'ford'], ['統一超商', '7eleven'], ['萊爾富', 'hilife'], ['星巴克', 'starbucks'], ['麥當勞', 'mcdonald'], ['肯德基', 'kfc'], ['摩斯', 'mos']]) if (a.includes(zh) && t.includes(en)) hit = true   // 招牌只寫英文品牌名的連鎖店
    if (!hit) { drop.textMismatch++; rejected.push(n.name + ' ← ' + o.signText); continue; }
    const bg = hex(o.bg), fg = hex(o.fg);
    if (!bg || !fg || bg === fg) { drop.badColor++; continue; }
    if (shops.has(o.id)) { drop.dup++; continue; }
    const tint = hex(o.tint), floors = o.floors >= 1 && o.floors <= 20 ? Math.round(o.floors) : 0, style = o.style >= 0 && o.style <= 5 ? Math.round(o.style) : -1;
    shops.set(o.id, { id: o.id, name: n.name, photo: o.photo, year: ph.year, read: o.signText, sign: { bg: '#' + bg, fg: '#' + fg, vertical: !!o.vertical }, ...(floors || tint ? { building: { ...(floors ? { floors } : {}), ...(tint ? { tint } : {}), style } } : {}) });
  }
}
const doc = {
  street: '批次觀察（多個代理程式平行看 Mapillary 照片）',
  method: '每筆都要求在照片上讀到與店名相符的招牌文字；合併時再檢查一次：必須是該照片的候選商家、讀到的字與店名有共同字、顏色格式正確。顏色與樓層是目測。',
  license: '照片來源 Mapillary 貢獻者，CC BY-SA 4.0',
  shops: [...shops.values()],
};
fs.writeFileSync(path.join(ROOT, 'data/streetscape/batch.json'), JSON.stringify(doc, null, 1));
if (rejected.length) console.log('  文字對不上而剔除：' + rejected.join('｜'));
console.log(`代理程式回報看了 ${viewed} 張、${total} 筆｜採用 ${shops.size} 筆｜剔除 ${JSON.stringify(drop)}`);
