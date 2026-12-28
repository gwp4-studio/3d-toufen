// 由 OpenStreetMap 原始資料產生頭份市中心的世界資料。
// 用法：node tools/build-world.mjs
// 輸出：data/world.json（基線資料）、site/world.js（網站離線載入）、data/plan.svg（平面規劃圖）
//
// 概念取自 hd2d-world-builder：先把場地寫成帶單位的資料（world.json），再由同一份資料
// 產生平面圖、可走的 3D 場景與通行檢查。原 skill 的地面只支援軸對齊矩形，
// 真實街道是斜的，所以這裡改成「折線道路 + 多邊形建物」的延伸格式（version 見下）。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { rng, hash, area, pip, bbox, nearestOnSeg, polysIntersect, round1, Grid } from './geo.mjs'
import { CATEGORIES, goodsFor, greetingFor } from './catalog.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const osm = JSON.parse(fs.readFileSync(path.join(root, 'data/raw/osm.json'), 'utf8')).elements

// ---- 投影：以範圍中心為原點的區域公尺座標 ----
const BOX = { S: 24.674, W: 120.889, N: 24.712, E: 120.924 }   // 頭份連續市區（西鄰竹南、東到國道以東）
const lat0 = (BOX.S + BOX.N) / 2, lon0 = (BOX.W + BOX.E) / 2
const MX = 111320 * Math.cos((lat0 * Math.PI) / 180), MZ = 110950
const proj = (lat, lon) => [(lon - lon0) * MX, -(lat - lat0) * MZ]
const HX = ((BOX.E - BOX.W) / 2) * MX, HZ = ((BOX.N - BOX.S) / 2) * MZ
const bounds = { x: -Math.floor(HX), z: -Math.floor(HZ), X: Math.floor(HX), Z: Math.floor(HZ) }
const inBounds = (x, z, m = 0) => x > bounds.x + m && x < bounds.X - m && z > bounds.z + m && z < bounds.Z - m

const nodes = new Map()
for (const e of osm) if (e.type === 'node') nodes.set(e.id, proj(e.lat, e.lon))
const wayPts = w => w.nodes.map(id => nodes.get(id)).filter(Boolean)
const ring = w => { const p = wayPts(w); if (p.length > 1 && p[0][0] === p.at(-1)[0] && p[0][1] === p.at(-1)[1]) p.pop(); return p }

// ---- 道路 ----
const ROAD = {
  motorway: [20, 'motorway'], motorway_link: [9, 'motorway'], primary: [16, 'main'], primary_link: [8, 'main'],
  secondary: [13, 'main'], tertiary: [10, 'street'], unclassified: [8, 'street'], residential: [7, 'street'],
  service: [4.5, 'lane'], pedestrian: [5, 'walk'], footway: [2.4, 'walk'], path: [2.4, 'walk'], steps: [2.4, 'walk'],
  cycleway: [2.4, 'walk'], track: [3, 'lane'],
}
const roads = []
for (const e of osm) {
  if (e.type !== 'way' || !e.tags?.highway || !ROAD[e.tags.highway]) continue
  const pts = wayPts(e)
  if (pts.length < 2) continue
  const [width, kind] = ROAD[e.tags.highway]
  const zebra = e.tags.footway === 'crossing' || e.tags.highway === 'crossing'
  roads.push({ name: e.tags.name || '', hw: e.tags.highway, kind: zebra ? 'zebra' : kind, width: zebra ? 4 : width, pts, bridge: !!e.tags.bridge, tunnel: !!e.tags.tunnel })
}
const segs = []
for (const r of roads) for (let i = 0; i < r.pts.length - 1; i++) segs.push({ r, a: r.pts[i], b: r.pts[i + 1] })
const segGrid = new Grid(40)
for (const s of segs) { const h = s.r.width / 2; segGrid.addBox(Math.min(s.a[0], s.b[0]) - h, Math.min(s.a[1], s.b[1]) - h, Math.max(s.a[0], s.b[0]) + h, Math.max(s.a[1], s.b[1]) + h, s) }
const nearRoad = (x, z, pad, filter) => {
  for (const s of segGrid.near(x, z, Math.max(1, pad))) {
    if (filter && !filter(s.r)) continue
    if (nearestOnSeg(x, z, s.a[0], s.a[1], s.b[0], s.b[1])[0] < s.r.width / 2 + pad) return true
  }
  return false
}

// ---- 國道：高架與路堤 ----
const DECK = 6.2
const viaduct = []
const tunnels = segs.filter(s => s.r.tunnel && s.r.kind !== 'motorway')
for (const r of roads) {
  if (r.kind !== 'motorway') continue
  for (let i = 0; i < r.pts.length - 1; i++) {
    const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], len = Math.hypot(bx - ax, bz - az)
    if (len < 0.3) continue
    const n = Math.max(1, Math.ceil(len / 12)), ux = (bx - ax) / len, uz = (bz - az) / len, h = r.width / 2 + 0.8
    for (let k = 0; k < n; k++) {
      const s0 = (len * k) / n - 0.05, s1 = (len * (k + 1)) / n + 0.05, cx = ax + ux * (s0 + s1) / 2, cz = az + uz * (s0 + s1) / 2
      const under = tunnels.some(t => nearestOnSeg(cx, cz, t.a[0], t.a[1], t.b[0], t.b[1])[0] < t.r.width / 2 + 5)
      const q = (along, side) => [ax + ux * along - uz * h * side, az + uz * along + ux * h * side]
      viaduct.push({ kind: r.bridge || under ? 'bridge' : 'bank', top: DECK, mid: [cx, cz], outline: [q(s0, 1), q(s1, 1), q(s1, -1), q(s0, -1)] })
    }
  }
}
const vGrid = new Grid(40)
for (const v of viaduct) vGrid.addBox(...bbox(v.outline), v)
const onBank = (x, z, pad = 0) => vGrid.near(x, z, pad + 1).some(v => v.kind === 'bank' && Math.hypot(v.mid[0] - x, v.mid[1] - z) < 30 && (pip(v.outline, x, z) || (pad && v.outline.some((p, i) => nearestOnSeg(x, z, p[0], p[1], v.outline[(i + 1) % 4][0], v.outline[(i + 1) % 4][1])[0] < pad))))

// ---- 門牌（Overture Addresses）----
const half = t => String(t || '').replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 65248)).replace(/\s+/g, '')
const addrRaw = JSON.parse(fs.readFileSync(path.join(root, 'data/raw/overture-addresses.json'), 'utf8')).addresses
const addrs = [], addrIndex = new Map(), addrGrid = new Grid(40)
for (const a of addrRaw) {
  const [x, z] = proj(a.lat, a.lon)
  if (!inBounds(x, z, 0) || !a.street || !a.number) continue
  const street = half(a.street), number = half(a.number)
  addrs.push(addrGrid.addPt(x, z, [x, z, street + number]))
  const key = street + '|' + (number.match(/\d+/) || [''])[0]
  if (!addrIndex.has(key)) addrIndex.set(key, [x, z])
}
// 把商家地址對到門牌點。來源的寫法很雜，三種都要認得：
//   「苗栗縣頭份鎮中正路67號1樓」（帶縣市鄉鎮前綴）、「中華路600-8號」（用橫線表示之）、「No. 1151, Sec. 2, Zhonghua Rd」（英文）
const streetSet = new Set(), CN = '一二三四五六七八九十'
for (const a of addrRaw) if (a.street) streetSet.add(half(a.street))
// 英文路名 → 中文：用 OSM 道路的 name:en 對照（去掉 Road/Street 與段別後比對）
const enKey = t => t.toLowerCase().replace(/\b(section|sec)\.?\s*\d+/g, '').replace(/\b(road|rd|street|st|boulevard|blvd|avenue|ave)\b\.?/g, m => ' ' + m[0]).replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim()
const enRoad = new Map()
for (const e of osm) { const t = e.tags; if (t?.highway && t.name && t['name:en']) enRoad.set(enKey(t['name:en']), t.name.replace(/[一二三四五六七八九十]段$/, '')) }
const PINYIN = { jianguo: '建國', gongyi: '公義', kezhuan: '科專', ziqiang: '自強', dabu: '大埔', gongbei: '公北', gongyuan: '公園', zhonghua: '中華', zhongzheng: '中正', zhongyang: '中央', zhongshan: '中山', minzu: '民族', minquan: '民權', minsheng: '民生', xindong: '信東', xinyi: '信義', renai: '仁愛', heping: '和平', zhongxiao: '忠孝', shangshun: '尚順', dongmin: '東民', yimin: '義民', beishi: '北勢', rixin: '日新', wenhua: '文化', guangfu: '光復', zhongxing: '中興', dongxing: '東興', shanxia: '山下', xingfu: '幸福', kexue: '科學', keyan: '科研', kedong: '科東', kebei: '科北', dacheng: '大成', datong: '大同', yongzhen: '永貞', xinghua: '興華', houzhuang: '後庄', shangzhuang: '上庄', tianliao: '田寮', bade: '八德', chenggong: '成功' }
const addrStat = { zh: 0, en: 0, miss: 0, approx: 0 }
const doorOf = text => {
  if (!text) return null
  const h = String(text).replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 65248))   // 英文地址要保留空白
  let street = '', num = ''
  if (/[A-Za-z]{3}/.test(h)) {
    num = (h.match(/No\.?\s*(\d+)/i) || h.match(/(\d+)\s*號/) || h.match(/^\s*(\d+)/) || [])[1] || ''
    const rd = h.match(/([A-Z][A-Za-z0-9' ]*?)\s+(Rd|Road|St|Street|Blvd|Boulevard|Ave|Avenue)\b/)
    let zh = rd && enRoad.get(enKey(rd[1] + ' ' + rd[2]))
    if (rd && !zh) {
      // OSM 沒有英文名的路：用少量人工對照的拼音，加上「7th → 七」的序數規則，而且結果必須是門牌資料裡真的有的路名
      const o = rd[1].match(/^(.*?)\s*(\d+)(?:st|nd|rd|th)$/i), base = PINYIN[(o ? o[1] : rd[1]).toLowerCase().replace(/[^a-z]/g, '')]
      const guess = base && base + (o ? CN[o[2] - 1] : '') + (/^(St|Street)$/.test(rd[2]) ? '街' : '路')
      if (guess && [...streetSet].some(t => t === guess || t.startsWith(guess))) zh = guess
    }
    if (zh && num) {
      const sec = h.match(/Sec(?:tion|\.)?\s*(\d)/i), ln = h.match(/(?:Ln|Lane)\.?\s*(\d+)/i), al = h.match(/(?:Aly|Alley)\.?\s*(\d+)/i)
      street = zh + (sec ? CN[sec[1] - 1] + '段' : '') + (ln ? ln[1] + '巷' : '') + (al ? al[1] + '弄' : '')
    }
  } else {
    const t = h.replace(/\s/g, '').replace(/(\d)段/g, (m, d) => CN[d - 1] + '段'), m = t.match(/(\d+)(?:[-之~、]\d+)*號/)
    if (m) {
      num = m[1]
      const pre = t.slice(0, m.index).replace(/\d+鄰$/, '')
      for (let i = 0; i < pre.length - 1; i++) if (streetSet.has(pre.slice(i))) { street = pre.slice(i); break }   // 由長到短找出真正的路名
    }
  }
  let hit = street && num ? addrIndex.get(street + '|' + num) : null, approx = false
  if (!hit && street && num) {
    // 資料裡沒有這個號：用同一條路、同單雙號、相差 8 號以內最接近的門牌代替
    for (let d = 2; d <= 8 && !hit; d += 2) hit = addrIndex.get(street + '|' + (+num + d)) || addrIndex.get(street + '|' + (+num - d)) || null
    if (hit) { approx = true; addrStat.approx++ }
  }
  if (!hit && /[A-Za-z]{3}/.test(h)) { const rd = h.match(/([A-Z][A-Za-z0-9' ]*?)\s+(Rd|Road|St|Street|Blvd|Boulevard|Ave|Avenue)\b/); const k = rd ? rd[0] + (street ? '（有路名、沒有這個號）' : '') : '（認不出路名）'; enMiss.set(k, (enMiss.get(k) || 0) + 1) }
  if (hit) addrStat[/[A-Za-z]{3}/.test(h) ? 'en' : 'zh']++; else addrStat.miss++
  return hit ? { pos: hit, text: street + num + '號' } : null
}
const nearestAddr = (x, z, max) => { let best = null, bd = max; for (const a of addrGrid.near(x, z, max)) { const d = Math.abs(a[0] - x) + Math.abs(a[1] - z); if (d < bd) { bd = d; best = a } } return best }

// ---- 水系與面狀區域 ----
const water = []
const areas = []
const AREA_KIND = t => t.leisure === 'park' ? 'park' : t.amenity === 'parking' ? 'parking' : t.amenity === 'school' ? 'school'
  : t.landuse === 'farmland' ? 'farm' : t.landuse === 'religious' ? 'plaza' : ['construction', 'quarry'].includes(t.landuse) ? 'dirt'
  : t.amenity === 'marketplace' ? 'plaza' : t.amenity === 'bus_station' ? 'parking' : null
for (const e of osm) {
  if (e.type !== 'way' || !e.tags) continue
  if (e.tags.waterway) { const pts = wayPts(e); if (pts.length > 1) water.push({ name: e.tags.name || '', width: e.tags.waterway === 'stream' ? 7 : 3, pts }) }
  const kind = AREA_KIND(e.tags)
  if (kind && !e.tags.building) { const outline = ring(e); if (outline.length >= 3) areas.push({ name: e.tags.name || '', kind, outline }) }
}
const areaGrid = new Grid(40), waterGrid = new Grid(40)
for (const a of areas) areaGrid.addBox(...bbox(a.outline), a)
for (const w of water) for (let i = 1; i < w.pts.length; i++) { const a = w.pts[i - 1], b = w.pts[i], h = w.width / 2; waterGrid.addBox(Math.min(a[0], b[0]) - h, Math.min(a[1], b[1]) - h, Math.max(a[0], b[0]) + h, Math.max(a[1], b[1]) + h, { w, a, b }) }
const inArea = (x, z) => areaGrid.near(x, z, 0.5).some(a => pip(a.outline, x, z))
const nearWater = (x, z, pad) => waterGrid.near(x, z, pad + 0.5).some(s => nearestOnSeg(x, z, s.a[0], s.a[1], s.b[0], s.b[1])[0] < s.w.width / 2 + pad)

// ---- 建物：Overture Maps 輪廓（OSM 人工輪廓 + 東亞機器辨識輪廓）----
const WALLS = ['f2ece0', 'e8e0d0', 'dcd6cc', 'e6d3c4', 'd9e2d6', 'c9b9a6', 'd8cdbb', 'ece6d8', 'cfc6bd', 'e3d9c6', 'dba99c', 'cf9a8e', 'c4c4be', 'b9bab6', 'e2b8a8']
const TIN = ['b8473b', '3f7d5a', '3d6d9e', '8c8f93', 'a85a3a']
const ROOF = ['9a9690', 'a8a39b', '8f8a84', 'b0aaa0']
const overture = JSON.parse(fs.readFileSync(path.join(root, 'data/raw/overture-buildings.json'), 'utf8'))
const places = JSON.parse(fs.readFileSync(path.join(root, 'data/raw/overture-places.json'), 'utf8'))
const centroid = poly => [poly.reduce((t, p) => t + p[0], 0) / poly.length, poly.reduce((t, p) => t + p[1], 0) / poly.length]
const ML_SHIFT = [2, 2]
const buildings = [], bGrid = new Grid(40)
const pushB = b => { b.box = bbox(b.outline); buildings.push(b); bGrid.addBox(...b.box, b) }
let dropped = 0
for (const b of overture.buildings) {
  let outline = b.geometry.coordinates[0].map(([lon, lat]) => proj(lat, lon))
  // 衛星影像辨識的輪廓是屋頂位置，整體偏離門牌點；用「門牌落在輪廓內的數量最多」求出的位移校正（東 2 m、南 2 m）
  if (b.source !== 'OpenStreetMap') outline = outline.map(([x, z]) => [x + ML_SHIFT[0], z + ML_SHIFT[1]])
  outline = outline.filter((p, i) => { const q = outline[(i + 1) % outline.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.15 })
  if (outline.length < 3) continue
  const a = Math.abs(area(outline)), [cx, cz] = centroid(outline)
  if (a < 12 || !inBounds(cx, cz, -30)) continue
  // 機器辨識的輪廓偶爾會壓到馬路：車道中線穿過的輪廓直接捨棄，免得把路堵死
  const blocksRoad = segGrid.box(...bbox(outline)).some(s => ['main', 'street'].includes(s.r.kind) && [0.25, 0.5, 0.75].some(t => pip(outline, s.a[0] + (s.b[0] - s.a[0]) * t, s.a[1] + (s.b[1] - s.a[1]) * t)))
  if (blocksRoad && b.source !== 'OpenStreetMap') { dropped++; continue }
  if (vGrid.box(...bbox(outline)).some(v => polysIntersect(v.outline, outline))) { dropped++; continue }
  const r = rng(hash(b.id))
  const nearMain = segGrid.near(cx, cz, 40).some(s => s.r.kind === 'main' && nearestOnSeg(cx, cz, s.a[0], s.a[1], s.b[0], s.b[1])[0] < 40)
  const floors = b.floors || (b.height ? b.height / 3.3 : a > 1800 ? 4 + Math.floor(r() * 4) : nearMain ? 3 + Math.floor(r() * 4) + (r() < 0.08 ? 5 : 0) : 2 + Math.floor(r() * 3))
  pushB({
    name: b.name || '', cls: b.cls || '', src: b.source === 'OpenStreetMap' ? 'osm' : 'ml', outline, top: round1(floors * 3.3 + 0.6), est: !(b.floors || b.height),
    tint: WALLS[Math.floor(r() * WALLS.length)], roof: ROOF[Math.floor(r() * ROOF.length)], style: Math.floor(r() * 3),
    shed: a < 400 && r() < 0.35 ? TIN[Math.floor(r() * TIN.length)] : '',
  })
}
// OSM 上有名字的建物，把名字補到對應的輪廓上
for (const e of osm) {
  if (e.type !== 'way' || !e.tags?.building || !e.tags.name) continue
  const o = ring(e); if (o.length < 3) continue
  const [cx, cz] = centroid(o)
  const hitB = bGrid.near(cx, cz, 1).find(b => pip(b.outline, cx, cz))
  if (hitB && !hitB.name) hitB.name = e.tags.name
}
const osmCount = buildings.length

// ---- 建物：沿街補上的街屋（OSM 在此區只有少數建物輪廓，其餘為程序化補全）----
const hit = (poly, pad) => {
  const [x, z, X, Z] = bbox(poly), cx = (x + X) / 2, cz = (z + Z) / 2
  const probes = [[cx, cz], ...poly, ...poly.map((p, i) => [(p[0] + poly[(i + 1) % 4][0]) / 2, (p[1] + poly[(i + 1) % 4][1]) / 2])]
  for (const [px, pz] of probes) {
    if (!inBounds(px, pz, 4)) return (why.edge++, true)
    if (nearRoad(px, pz, pad)) return (why.road++, true)
    if (inArea(px, pz)) return (why.area++, true)
    if (nearWater(px, pz, 1.5)) return (why.water++, true)
  }
  for (const b of bGrid.box(x, z, X, Z)) if (polysIntersect(poly, b.outline)) return (why[b.src === 'gen' ? 'gen' : 'real']++, true)
  return false
}
const why = { edge: 0, road: 0, area: 0, water: 0, gen: 0, real: 0 }
const rand = rng(20261227)
// ---- 依門牌補建物：門牌點是官方資料，代表那裡真的有房子。沒有被任何輪廓蓋到的門牌，各補一棟朝向最近道路的街屋 ----
// （舊做法是沿著每條路把空位填滿，位置與實際不符，已移除）
const covered = (x, z) => bGrid.near(x, z, 2).some(b => pip(b.outline, x, z))
const sites = [], siteGrid = new Grid(20)
for (const a of addrs) {
  if (covered(a[0], a[1])) continue
  const near = siteGrid.near(a[0], a[1], 2.4).find(t => Math.hypot(t.x - a[0], t.z - a[1]) < 2.4)
  if (near) { near.n++; continue }
  sites.push(siteGrid.addPt(a[0], a[1], { x: a[0], z: a[1], n: 1 }))
}
let fromAddr = 0, addrSkipped = 0
for (const t of sites) {
  // 最近的道路決定朝向
  let best = null
  for (const sg of segGrid.near(t.x, t.z, 50)) {
    if (sg.r.kind === 'motorway' || sg.r.kind === 'zebra' || sg.r.kind === 'walk') continue
    const [d, qx, qz] = nearestOnSeg(t.x, t.z, sg.a[0], sg.a[1], sg.b[0], sg.b[1])
    if (d < 50 && (!best || d - sg.r.width / 2 < best.gap)) best = { gap: d - sg.r.width / 2, qx, qz, sg, d }
  }
  let ux = 1, uz = 0, nx = 0, nz = 1, gap = 99, main = false
  if (best && best.d > 0.5) {
    nx = (t.x - best.qx) / best.d; nz = (t.z - best.qz) / best.d; ux = -nz; uz = nx; gap = best.gap; main = best.sg.r.kind === 'main' || best.sg.r.kind === 'street'
  }
  // 寬度看隔壁門牌有多近
  let dmin = 99
  for (const o of siteGrid.near(t.x, t.z, 10)) if (o !== t) dmin = Math.min(dmin, Math.hypot(o.x - t.x, o.z - t.z))
  let placed = false
  for (const [ws, depth] of [[1, 8 + rand() * 4], [0.85, 7], [0.7, 5.5]]) {
    const w = (Math.max(3.8, Math.min(dmin, 8)) - 0.3) * ws
    // 門牌點當作房子中心，但門面不能壓到路上
    const front = Math.min(depth / 2, Math.max(0.5, gap - 1.6)), back = depth - front
    const p = (along, out) => [t.x + ux * along + nx * out, t.z + uz * along + nz * out]
    const poly = [p(-w / 2, -front), p(w / 2, -front), p(w / 2, back), p(-w / 2, back)]
    if (hit(poly, 1.2)) continue
    const floors = t.n >= 10 ? Math.min(12, 4 + Math.ceil(t.n / 6)) : t.n >= 4 ? 4 + Math.floor(rand() * 2) : main ? 3 + Math.floor(rand() * 2) : 2 + Math.floor(rand() * 3)
    pushB({
      name: '', src: 'gen', outline: poly, top: round1(floors * 3.3 + 0.6), est: true, style: Math.floor(rand() * 3), units: t.n,
      tint: WALLS[Math.floor(rand() * WALLS.length)], roof: ROOF[Math.floor(rand() * ROOF.length)],
      shed: rand() < 0.4 ? TIN[Math.floor(rand() * TIN.length)] : '',
    })
    fromAddr++; placed = true
    break
  }
  if (!placed) addrSkipped++
}
console.log('  擺不下的原因（含重試）', JSON.stringify(why))
console.log(`依門牌補建物 ${fromAddr} 棟｜擺不下而略過的門牌位置 ${addrSkipped}｜已被真實輪廓涵蓋的門牌 ${addrs.length - sites.reduce((n, t) => n + t.n, 0)}`)

// ---- 樹木 ----
const trees = [], tGrid = new Grid(20)
const pushTree = t => { trees.push(t); tGrid.addPt(t[0], t[1], t) }
const treeNear = (x, z, d) => tGrid.near(x, z, d).some(t => Math.hypot(t[0] - x, t[1] - z) < d)
const inBuilding = (x, z, pad = 0) => bGrid.near(x, z, pad + 0.5).some(b => {
  const [bx, bz, bX, bZ] = b.box
  if (x < bx - pad || x > bX + pad || z < bz - pad || z > bZ + pad) return false
  if (pip(b.outline, x, z)) return true
  if (!pad) return false
  return b.outline.some((p, i) => nearestOnSeg(x, z, p[0], p[1], b.outline[(i + 1) % b.outline.length][0], b.outline[(i + 1) % b.outline.length][1])[0] < pad)
})
for (const a of areas.filter(a => a.kind === 'park' || a.kind === 'school' || a.kind === 'plaza')) {
  const [x, z, X, Z] = bbox(a.outline), n = Math.min(60, Math.round(Math.abs(area(a.outline)) / (a.kind === 'park' ? 90 : 500)))
  for (let i = 0, tries = 0; i < n && tries < n * 12; tries++) {
    const px = x + rand() * (X - x), pz = z + rand() * (Z - z)
    if (!pip(a.outline, px, pz) || inBuilding(px, pz, 2) || nearRoad(px, pz, 1.5) || treeNear(px, pz, 4)) continue
    pushTree([px, pz, Math.floor(rand() * 3), 0.85 + rand() * 0.5]); i++
  }
}
const cover = JSON.parse(fs.readFileSync(path.join(root, 'data/raw/overture-landcover.json'), 'utf8')).cover
const forests = cover.filter(c => c.subtype === 'forest').flatMap(c => c.geometry.type === 'MultiPolygon' ? c.geometry.coordinates.map(p => p[0]) : [c.geometry.coordinates[0]]).map(ringPts => { const o = ringPts.filter((_, i) => i % 4 === 0).map(([lon, lat]) => proj(lat, lon)); return { o, box: bbox(o) } }).filter(f => f.o.length >= 3)
const parkTrees = trees.length
for (let i = 0; i < 120000 && trees.length < parkTrees + 3200; i++) {
  const px = bounds.x + rand() * (bounds.X - bounds.x), pz = bounds.z + rand() * (bounds.Z - bounds.z)
  if (!forests.some(f => px >= f.box[0] && px <= f.box[2] && pz >= f.box[1] && pz <= f.box[3] && pip(f.o, px, pz))) continue
  if (!inBounds(px, pz, 3) || inBuilding(px, pz, 2) || nearRoad(px, pz, 1.5) || nearWater(px, pz, 1.5) || onBank(px, pz, 1) || treeNear(px, pz, 4.5)) continue
  pushTree([px, pz, Math.floor(rand() * 3), 0.8 + rand() * 0.6])
}
const forestTrees = trees.length - parkTrees
for (let i = 0; i < 34000 && trees.length < parkTrees + forestTrees + 3200; i++) {
  const px = bounds.x + rand() * (bounds.X - bounds.x), pz = bounds.z + rand() * (bounds.Z - bounds.z)
  if (!inBounds(px, pz, 3) || inBuilding(px, pz, 2.5) || nearRoad(px, pz, 2.5) || nearWater(px, pz, 2) || onBank(px, pz, 1) || treeNear(px, pz, 5)) continue
  pushTree([px, pz, Math.floor(rand() * 3), 0.8 + rand() * 0.6])
}

// ---- 商家 NPC：Overture Places（信心度 ≥ 0.7）併入 OSM 的營業時間 ----
const OV_CAT = {
  restaurant: 'restaurant', food_and_drink: 'restaurant', casual_eatery: 'restaurant', bar: 'restaurant', food_truck_stand: 'streetfood',
  fast_food_restaurant: 'fast_food', coffee_shop: 'cafe', cafe: 'cafe', non_alcoholic_beverage_venue: 'beverages', smoothie_juice_bar: 'beverages',
  food_and_beverage_store: 'supermarket', convenience_store: 'convenience', superstore: 'supermarket', warehouse_club_store: 'supermarket',
  pharmacy_and_drug_store: 'pharmacy', personal_care_and_beauty_store: 'chemist', electronics_store: 'electronics', hardware_home_and_garden_store: 'doityourself',
  fashion_and_apparel_store: 'clothes', flowers_and_gifts_store: 'gift', sporting_goods_store: 'sports', sports_and_recreation: 'sports',
  books_music_and_video_store: 'books', arts_crafts_and_hobby_store: 'books', musical_instrument_and_pro_audio_store: 'books',
  toys_and_games_store: 'variety_store', shopping: 'variety_store', specialty_store: 'variety_store', shopping_mall: 'variety_store',
  personal_or_beauty_service: 'beauty', wellness_service: 'beauty', automotive_service: 'auto', vehicle_service: 'auto', auto_dealer: 'auto', vehicle_dealer: 'auto', vehicle_parts_store: 'auto',
  animal_or_pet_service: 'pet', hotel: 'hotel', lodging: 'hotel', laundry_service: 'laundry',
  arcade: 'entertainment', gaming_venue: 'entertainment', music_venue: 'entertainment', movie_theater: 'entertainment', dance_club: 'entertainment', arts_and_entertainment: 'entertainment',
  gym: 'entertainment', sport_or_fitness_facility: 'entertainment', gas_station: 'fuel', bank_or_credit_union: 'bank', financial_service: 'bank',
  hospital: 'hospital', specialized_health_care: 'clinic', medical_service: 'clinic', health_care: 'clinic', pediatric_clinic: 'clinic', diagnostics_imaging_or_lab_service: 'clinic',
  complementary_and_alternative_medicine: 'clinic', reproductive_perinatal_and_womens_care: 'clinic', specialized_medical_facility: 'clinic', vision_or_eye_care_clinic: 'optician', dental_clinic: 'dentist',
  educational_service: 'education', specialty_school: 'education', tutoring_service: 'education', education: 'education', place_of_learning: 'education',
  elementary_school: 'school', preschool: 'school', government_office: 'gov', government_department: 'gov', community_and_government: 'gov', civic_organization: 'gov', social_or_community_service: 'gov',
  religious_organization: 'place_of_worship', christian_place_of_worship: 'place_of_worship', real_estate_service: 'realestate',
  professional_service: 'service', home_service: 'service', corporate_or_business_office: 'service', supplier_or_distributor: 'service', technical_service: 'service',
  media_service: 'service', travel_service: 'service', event_or_party_service: 'service', shipping_or_delivery_service: 'service', null: 'variety_store',
}
const poiCat = t => (t.shop && (CATEGORIES[t.shop] ? t.shop : 'variety_store')) || (CATEGORIES[t.amenity] ? t.amenity : null)
// Meta 的店名常帶一長串行銷字，只留第一段當顯示名
const shortName = n => { const m = n.split(/[\/｜|（(【『「\-—–~～]/)[0].trim(); return (m.length >= 2 ? m : n).slice(0, 18) }
const norm = n => n.replace(/\s|頭份|分店|門市|店$/g, '').toLowerCase()
const cand = [], candGrid = new Grid(60)
for (const e of osm) {
  const t = e.tags
  if (!t?.name) continue
  const cat = poiCat(t)
  if (!cat) continue
  const pos = e.type === 'node' ? proj(e.lat, e.lon) : e.center ? proj(e.center.lat, e.center.lon) : null
  if (!pos) continue
  candGrid.addPt(pos[0], pos[1], cand[cand.length] = {
    id: e.type[0] + e.id, name: t.name + (t.branch ? ' ' + t.branch : ''), cat, pos, score: 2, cuisine: t.cuisine || '', hours: t.opening_hours || '',
    addr: t['addr:full'] || [t['addr:city'], t['addr:district'], t['addr:street'], t['addr:housenumber'] && t['addr:housenumber'] + '號'].filter(Boolean).join(''),
    phone: t.phone || t['contact:phone'] || '', web: t.website || t['contact:website'] || '', from: `OpenStreetMap ${e.type}/${e.id}`, link: `https://www.openstreetmap.org/${e.type}/${e.id}`,
  })
}
const enMiss = new Map()
// 驗證：OSM 上的商家位置是人工標的，拿它們的地址去比對門牌，看兩者差多遠
{
  const gaps = []
  for (const c of cand) { const h = doorOf(c.addr); if (h) gaps.push(Math.hypot(h.pos[0] - c.pos[0], h.pos[1] - c.pos[1])) }
  gaps.sort((p, q) => p - q)
  if (gaps.length) console.log(`門牌比對驗證（OSM 商家 ${gaps.length} 家）：與人工標的位置相差 中位 ${gaps[gaps.length >> 1].toFixed(0)} m、九成在 ${gaps[Math.floor(gaps.length * 0.9)].toFixed(0)} m 內、超過 100 m 的 ${gaps.filter(g => g > 100).length} 家`)
  addrStat.zh = addrStat.en = addrStat.miss = addrStat.approx = 0; enMiss.clear()
}
let merged = 0, doors = 0
for (const p of places.places) {
  if (!p.name || (p.confidence || 0) < 0.5 || p.category === 'atm') continue
  const cat = OV_CAT[String(p.category)]
  if (!cat) continue
  const hitDoor = doorOf(p.addr), door = hitDoor && hitDoor.pos, pos = door || proj(p.lat, p.lon), name = shortName(p.name), key = norm(name)
  if (hitDoor && /[A-Za-z]{3}/.test(p.addr)) p.addr = hitDoor.text   // 英文地址換成對到的中文門牌
  if (door) doors++
  const twin = candGrid.near(pos[0], pos[1], 60).find(c => Math.hypot(c.pos[0] - pos[0], c.pos[1] - pos[1]) < 60 && key.length >= 2 && (norm(c.name).includes(key) || key.includes(norm(c.name))))
  if (twin) { twin.phone ||= p.phone || ''; twin.addr ||= p.addr || ''; twin.web ||= p.web || ''; merged++; continue }
  cand.push({ id: 'p' + p.id.slice(0, 8), name, full: p.name !== name ? p.name : '', cat, pos, score: p.confidence, cuisine: '', hours: '', addr: p.addr || '', phone: p.phone || '', web: p.web || '', from: `Overture Maps（${p.source}）`, link: '' })
}
console.log(`商家地址比對：中文對到 ${addrStat.zh}、英文對到 ${addrStat.en}（其中用鄰號推估 ${addrStat.approx}）、對不到 ${addrStat.miss}｜英中路名對照 ${enRoad.size} 條`)
console.log('  英文地址對不到的前幾名：' + [...enMiss].sort((p, q) => q[1] - p[1]).slice(0, 14).map(([k, v]) => `${k} ${v}`).join('、'))
cand.sort((a, b) => b.score - a.score)
const npcs = [], seen = new Set(), nGrid = new Grid(20)
const npcNear = (x, z, d) => nGrid.near(x, z, d).some(o => Math.hypot(o.x - x, o.z - z) < d)
// ---- 個別建模：每棟建物依輪廓、類別、名字與臨路面，決定自己的造型參數 ----
// kind：shop 透天街屋｜row 連棟街屋｜apt 公寓｜tower 大樓｜office 辦公商業｜factory 鐵皮廠房｜school 學校｜temple 廟宇｜house 獨棟
// fronts：面向道路的牆邊索引（第一個是主要門面）；win：這棟樓統一的窗型；style：外牆材質
const TEMPLE = /(宮|廟|祠|寺|教會|教堂|禪院|精舍)$|福德|義民廟|天主堂/, SCHOOL = /國小|國中|高中|高職|學校|幼兒園|大學/, FACTORY = /廠|倉庫|物流|工業/, OFFICE = /醫院|銀行|廣場|百貨|飯店|旅館|市公所|公所|分局|郵局|農會|大樓|中心|館$/
const CLS_KIND = { temple: 'temple', school: 'school', library: 'office', industrial: 'factory', warehouse: 'factory', parking: 'factory', office: 'office', commercial: 'office', retail: 'office', supermarket: 'office', hospital: 'office', post_office: 'office', transportation: 'office', hotel: 'tower', apartments: 'apt', dormitory: 'apt' }
const FACTORY_TINT = ['aab4bd', '9fb0a4', 'b8bcc0', 'c2b8a4', '8fa3b5'], SCHOOL_TINT = ['ead9b8', 'e6cdb0', 'd9e0e6', 'efe2cc'], OFFICE_TINT = ['d6dde4', 'c8d4dc', 'e4e0d8', 'cfd8d2'], TEMPLE_ROOF = ['c9542e', 'd0672f', 'b8452b']
const kindCount = {}
for (const b of buildings) {
  const o = b.outline, r = rng(hash('m' + Math.round(b.box[0] * 10) + ',' + Math.round(b.box[1] * 10)))
  let signed = 0
  for (let i = 0; i < o.length; i++) { const p = o[i], q = o[(i + 1) % o.length]; signed += p[0] * q[1] - q[0] * p[1] }
  const sgn = signed > 0 ? 1 : -1, a = Math.abs(signed) / 2
  // 找面向道路的牆邊
  const facing = []
  let nearMain = false
  for (let i = 0; i < o.length; i++) {
    const [ax, az] = o[i], [bx, bz] = o[(i + 1) % o.length], len = Math.hypot(bx - ax, bz - az)
    if (len < 2.5) continue
    const mx = (ax + bx) / 2, mz = (az + bz) / 2, nx = (bz - az) / len * sgn, nz = -(bx - ax) / len * sgn
    let best = 99, main = false
    for (const sg of segGrid.near(mx, mz, 18)) {
      if (sg.r.kind === 'motorway' || sg.r.kind === 'zebra' || sg.r.kind === 'walk') continue
      const [d, qx, qz] = nearestOnSeg(mx, mz, sg.a[0], sg.a[1], sg.b[0], sg.b[1])
      const gap = d - sg.r.width / 2
      if (gap < 12 && (qx - mx) * nx + (qz - mz) * nz > 0.5 && gap < best) { best = gap; main = sg.r.kind === 'main' || sg.r.kind === 'street' }
    }
    if (best < 99) { facing.push({ i, score: best - Math.min(len, 16) * 0.4, len, main }); if (main) nearMain = true }
  }
  facing.sort((p, q) => p.score - q.score)
  b.fronts = facing.slice(0, 5).map(f => f.i)
  const frontLen = facing[0]?.len || 0
  const known = !b.est, F0 = Math.round((b.top - 0.6) / 3.3), real = b.src !== 'gen'
  let kind = 'shop'
  if (real) {
    const byName = b.name ? (TEMPLE.test(b.name) ? 'temple' : SCHOOL.test(b.name) ? 'school' : FACTORY.test(b.name) ? 'factory' : OFFICE.test(b.name) ? 'office' : '') : ''
    kind = byName || CLS_KIND[b.cls] || ''
    if (!kind) {
      if (known && F0 >= 8) kind = 'tower'
      else if (known && F0 >= 5) kind = 'apt'
      else if (a > 1400 && !nearMain) kind = 'factory'
      else if (a > 900) kind = nearMain ? 'office' : 'factory'
      else if (a > 420 && !b.fronts.length) kind = 'factory'
      else if (!b.fronts.length && a < 150) kind = 'house'
      else if (frontLen > 13 && a > 150) kind = 'row'
      else if (a > 330) kind = 'apt'
      else kind = 'shop'
    }
    if (kind === 'apt' && known && F0 >= 8) kind = 'tower'
  } else kind = frontLen > 13 ? 'row' : 'shop'
  b.kind = kind
  kindCount[kind] = (kindCount[kind] || 0) + 1
  const pick = list => list[Math.floor(r() * list.length)]
  // 樓層：資料有就用資料，沒有才依造型給合理範圍（街景照片裡的街屋多為 3–5 層）
  if (!known) {
    const F = { shop: nearMain ? 3 + Math.floor(r() * 3) : 2 + Math.floor(r() * 3), row: nearMain ? 3 + Math.floor(r() * 3) : 2 + Math.floor(r() * 3), apt: 5 + Math.floor(r() * 3), tower: 9 + Math.floor(r() * 6), office: a > 2500 ? 3 + Math.floor(r() * 3) : 4 + Math.floor(r() * 6), factory: 2 + (a > 2500 ? 1 : 0), school: 3 + Math.floor(r() * 2), temple: 2, house: 1 + Math.floor(r() * 2) }[kind]
    b.top = round1(F * 3.3 + 0.6)
  }
  // 窗型與材質
  b.win = { shop: pick([0, 1, 2, 3, 4, 4, 2]), row: pick([0, 1, 2, 3, 4]), apt: pick([1, 2, 2, 3]), tower: pick([1, 2, 3, 5]), office: 5, factory: 6, school: 5, temple: 0, house: pick([0, 1, 4]) }[kind]
  if (kind === 'factory') { b.style = 5; b.tint = pick(FACTORY_TINT); b.roof = pick(['8c9aa6', '9aa39a', 'a85a3a', '7f8c99', '3f7d5a']); b.shed = '' }
  else if (kind === 'office') { b.style = r() < 0.55 ? 4 : 3; b.tint = pick(OFFICE_TINT); b.shed = '' }
  else if (kind === 'tower') { b.style = pick([0, 0, 2, 3]); b.shed = '' }
  else if (kind === 'school') { b.style = 3; b.tint = pick(SCHOOL_TINT); b.shed = '' }
  else if (kind === 'temple') { b.style = 3; b.tint = 'e8d2b0'; b.roof = pick(TEMPLE_ROOF); b.shed = '' }
  else if (kind === 'house') { b.style = pick([1, 3]); b.roof = pick(['b5563c', 'a85a3a', '8f8a84', '7d8790']); b.shed = '' }
}
// 地標：data/streetscape/*.json 的 buildings 以建物名對應，記的是照片上看到的實際外觀，蓋掉上面的推估
let seenLandmarks = 0
if (fs.existsSync(path.join(root, 'data/streetscape'))) for (const f of fs.readdirSync(path.join(root, 'data/streetscape')).filter(f => f.endsWith('.json')).sort()) {
  for (const L of JSON.parse(fs.readFileSync(path.join(root, 'data/streetscape', f), 'utf8')).buildings || []) {
    const b = buildings.find(b => b.name === L.name)
    if (!b) { console.log(`  地標對不到建物：${L.name}`); continue }
    kindCount[b.kind]--
    if (L.kind) b.kind = L.kind
    kindCount[b.kind] = (kindCount[b.kind] || 0) + 1
    if (L.height) b.top = L.height; else if (L.floors) b.top = round1(L.floors * 3.3 + 0.6)
    for (const k of ['tint', 'style', 'win', 'roof']) if (L[k] != null) b[k] = L[k]
    b.est = false; b.seen = true; b.shed = ''; if (L.note) b.note = L.note
    seenLandmarks++
  }
}
console.log(`地標（依照片建模）${seenLandmarks} 棟`)
console.log('造型：' + Object.entries(kindCount).sort((p, q) => q[1] - p[1]).map(([k, v]) => `${k} ${v}`).join('、'))

// 手機號碼可能是店主的私人電話，不放進公開資料；市話照常保留
const landline = p => { const d = String(p || '').replace(/\D/g, ''); return /^(8869|09|9\d{8}$)/.test(d) ? '' : (p || '') }
let unplaced = 0, nearWall = 0
const SKINS = ['f4d2b0', 'e9be96', 'd9a67c', 'f7dcc0'], HAIRS = ['2b2320', '3a2a1e', '1d1d24', '5b4636', '6e6e74', '8a5a3a']
const TOPS = ['d9534f', '3b7dd8', '39a36b', 'e0a030', '8a5bc4', 'e86a9a', '2f9aa8', 'f0f0ea', '4b5563']
const wallOf = new Map()   // 店員 → 背後那棟建物（街景觀察資料要用）
const edgeHit = (x, z, dx, dz, max) => {
  // 從 (x,z) 沿 (dx,dz) 找最近的建物牆面，回傳距離
  let best = null
  for (const b of new Set(bGrid.near(x, z, max))) {
    const [bx, bz, bX, bZ] = b.box
    if (x < bx - max || x > bX + max || z < bz - max || z > bZ + max) continue
    for (let i = 0; i < b.outline.length; i++) {
      const p = b.outline[i], q = b.outline[(i + 1) % b.outline.length], ex = q[0] - p[0], ez = q[1] - p[1], den = dx * ez - dz * ex
      if (Math.abs(den) < 1e-6) continue
      const t = ((p[0] - x) * ez - (p[1] - z) * ex) / den, u = ((p[0] - x) * dz - (p[1] - z) * dx) / den
      if (t > 0.2 && t < max && u >= 0 && u <= 1 && (!best || t < best.t)) best = { t, top: b.top, b }
    }
  }
  return best
}
// 來源分類有時是錯的（眼鏡行被標成服飾店）：店名明確時以店名為準
const NAME_CAT = [[/眼鏡/, 'optician'], [/藥局|藥房/, 'pharmacy'], [/牙醫|齒科/, 'dentist'], [/診所|中醫/, 'clinic'], [/機車行|車業|汽車|輪胎/, 'auto'], [/髮廊|美髮|理髮|美甲|美睫|沙龍/, 'beauty'], [/洗衣/, 'laundry'], [/書局|書店|文具/, 'books'], [/寵物/, 'pet'], [/不動產|房屋|地產/, 'realestate']]
let recat = 0
for (const c of cand) {
  const hit = NAME_CAT.find(([re, k]) => re.test(c.name) && CATEGORIES[k])
  if (hit && hit[1] !== c.cat && !['hospital', 'school', 'gov', 'place_of_worship', 'hotel', 'supermarket', 'convenience'].includes(c.cat) && !/餐|食|咖啡|茶|飯|麵|鍋/.test(c.name)) { c.cat = hit[1]; recat++ }
}
console.log(`依店名修正分類 ${recat} 家`)
for (const c of cand) {
  const { pos } = c
  if (!inBounds(pos[0], pos[1], 12)) continue
  const key = norm(c.name) + '|' + Math.round(pos[0] / 40) + ',' + Math.round(pos[1] / 40)
  if (seen.has(key)) continue
  seen.add(key)
  // 站到最近一條可走道路的路緣（人行道）上，面向馬路
  let pool = []
  for (const reach of [40, 120, 400]) { pool = [...new Set(segGrid.near(pos[0], pos[1], reach))].filter(s => s.r.kind !== 'motorway' && s.r.kind !== 'zebra'); if (pool.length >= 4) break }
  const near = pool.map(s => ({ s, n: nearestOnSeg(pos[0], pos[1], s.a[0], s.a[1], s.b[0], s.b[1]) })).sort((a, b) => a.n[0] - b.n[0]).slice(0, 4)
  let place = null
  for (const { s, n } of near) {
    const [, qx, qz] = n
    const len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) || 1
    const ux = (s.b[0] - s.a[0]) / len, uz = (s.b[1] - s.a[1]) / len
    let nx = -uz, nz = ux
    if ((pos[0] - qx) * nx + (pos[1] - qz) * nz < 0) { nx = -nx; nz = -nz }
    for (const shift of [0, 3.7, -3.7, 7.4, -7.4, 11.1, -11.1, 14.8, -14.8, 18.5, -18.5, 22.2, -22.2]) {
      const x = qx + ux * shift + nx * (s.r.width / 2 + 1.3), z = qz + uz * shift + nz * (s.r.width / 2 + 1.3)
      if (!inBounds(x, z, 3) || inBuilding(x, z, 0.7) || onBank(x, z, 0.8) || npcNear(x, z, 3.6)) continue
      place = { x, z, nx, nz, face: Math.atan2(-nx, -nz), road: s.r.name }
      break
    }
    if (place) break
  }
  if (!place) { unplaced++; continue }
  const r = rng(hash(c.name + c.id))
  const info = CATEGORIES[c.cat]
  // 店員背後的牆面掛招牌
  let wall = edgeHit(place.x, place.z, place.nx, place.nz, 14), signAt = null, signFace = null
  if (wall) signAt = [place.x + place.nx * (wall.t - 0.12), place.z + place.nz * (wall.t - 0.12)]
  else {
    // 正後方沒有牆（建物輪廓歪一點就會錯過）：改找 22 m 內最近的牆面，招牌掛在那裡並朝向店員
    let bd = 22
    for (const b of new Set(bGrid.near(place.x, place.z, 22))) for (let k = 0; k < b.outline.length; k++) {
      const p = b.outline[k], q = b.outline[(k + 1) % b.outline.length], [d, qx, qz] = nearestOnSeg(place.x, place.z, p[0], p[1], q[0], q[1])
      if (d > 0.6 && d < bd && Math.hypot(q[0] - p[0], q[1] - p[1]) > 2.5) { bd = d; const ux = (qx - place.x) / d, uz = (qz - place.z) / d; wall = { t: d, top: b.top, b }; signAt = [qx - ux * 0.12, qz - uz * 0.12]; signFace = Math.atan2(-ux, -uz); nearWall++ }
    }
  }
  const npc = {
    id: c.id, name: c.name, full: c.full || '', cat: c.cat, label: info.label, icon: info.icon, sells: info.sells,
    x: round1(place.x), z: round1(place.z), face: Math.round(place.face * 100) / 100, road: place.road,
    addr: c.addr || (near => near ? near[2] + '（鄰近門牌）' : '')(nearestAddr(pos[0], pos[1], 30)), phone: landline(c.phone), hours: c.hours, web: /(^|\D)0?9\d{8}(\D|$)/.test(String(c.web || '').replace(/[-\s]/g, '')) ? '' : c.web, cuisine: c.cuisine, from: c.from, link: c.link,
    ...(wall ? { sign: [round1(signAt[0]), round1(signAt[1])], wallTop: wall.top, ...(signFace != null ? { sf: Math.round(signFace * 100) / 100 } : {}) } : {}),
    greeting: greetingFor(c.cat, r), goods: goodsFor(c.cat, c.name, r),
    look: (() => {
      const base = { skin: SKINS[Math.floor(r() * SKINS.length)], hair: HAIRS[Math.floor(r() * HAIRS.length)], style: Math.floor(r() * 4), top: TOPS[Math.floor(r() * TOPS.length)], bottom: ['3a4252', '4a3f35', '2d3a4a', '5a5a62'][Math.floor(r() * 4)], acc: info.sells ? (r() < 0.6 ? 'apron' : 'cap') : (r() < 0.3 ? 'glasses' : 'none') }
      const U = {
        clinic: ['f0f0ea', 'none'], dentist: ['f0f0ea', 'glasses'], hospital: ['f0f0ea', 'none'], pharmacy: ['f0f0ea', 'glasses'],
        bank: ['2b3350', 'glasses'], gov: ['4b5563', 'glasses'], townhall: ['4b5563', 'none'], realestate: ['2b3350', 'none'], service: ['4b5563', 'none'], education: ['3b7dd8', 'glasses'],
        restaurant: [base.top, 'apron'], streetfood: [base.top, 'apron'], bakery: ['f0f0ea', 'apron'], beauty: ['2a2230', 'none'], auto: ['4b6a8a', 'cap'],
        convenience: ['e86a3a', 'apron'], supermarket: ['39a36b', 'apron'], beverages: ['2f9aa8', 'cap'], cafe: ['4a3f35', 'apron'], fuel: ['d9534f', 'cap'], place_of_worship: ['c9a03a', 'none'],
      }[c.cat]
      return U ? { ...base, top: U[0], acc: U[1], accColor: 'f0f0ea' } : base
    })(),
  }
  if (wall) wallOf.set(npc, wall.b)
  npcs.push(npc); nGrid.addPt(npc.x, npc.z, npc)
}

// ---- 路燈：沿主要道路兩側交錯 ----
const lamps = [], lGrid = new Grid(20), pGrid = new Grid(20)
for (const r of roads) {
  if (!['main', 'street'].includes(r.kind)) continue
  let d = 8, side = 1
  for (let i = 0; i < r.pts.length - 1; i++) {
    const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], len = Math.hypot(bx - ax, bz - az)
    if (len < 0.5) continue
    const ux = (bx - ax) / len, uz = (bz - az) / len
    for (; d < len; d += r.kind === 'main' ? 26 : 32, side = -side) {
      const x = ax + ux * d - uz * side * (r.width / 2 + 0.7), z = az + uz * d + ux * side * (r.width / 2 + 0.7)
      if (!inBounds(x, z, 4) || inBuilding(x, z, 0.6) || nearRoad(x, z, -0.3) || lGrid.near(x, z, 14).some(l => Math.hypot(l[0] - x, l[1] - z) < 14) || npcNear(x, z, 1.5)) continue
      lamps.push(lGrid.addPt(x, z, [round1(x), round1(z), Math.round(Math.atan2(uz * side, -ux * side) * 100) / 100]))
    }
    d -= len
  }
}

// ---- 街道設施：公車站、紅綠燈、消防栓、公共藝術等（OSM）----
const extras = JSON.parse(fs.readFileSync(path.join(root, 'data/raw/osm-extras.json'), 'utf8')).elements
const props = []
const curb = (x, z, out) => {
  // 靠到最近一條車道的路緣外側
  let best = null
  for (const s of segGrid.near(x, z, 30)) {
    if (!['main', 'street'].includes(s.r.kind)) continue
    const n = nearestOnSeg(x, z, s.a[0], s.a[1], s.b[0], s.b[1])
    if (!best || n[0] < best.n[0]) best = { s, n }
  }
  if (!best || best.n[0] > 25) return null
  const [, qx, qz] = best.n, s = best.s, len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) || 1
  let nx = -(s.b[1] - s.a[1]) / len, nz = (s.b[0] - s.a[0]) / len
  if ((x - qx) * nx + (z - qz) * nz < 0) { nx = -nx; nz = -nz }
  return { x: qx + nx * (s.r.width / 2 + out), z: qz + nz * (s.r.width / 2 + out), a: Math.atan2(-nx, -nz), ux: (s.b[0] - s.a[0]) / len, uz: (s.b[1] - s.a[1]) / len }
}
const PROP = { bus_stop: 'bus', traffic_signals: 'signal', fire_hydrant: 'hydrant', artwork: 'art', vending_machine: 'vending', bicycle_rental: 'bike', toilets: 'toilet', parcel_locker: 'locker' }
for (const e of extras) {
  if (e.type !== 'node' || !e.tags) continue
  const t = PROP[e.tags.highway] || PROP[e.tags.emergency] || PROP[e.tags.tourism] || PROP[e.tags.amenity]
  if (!t) continue
  let [x, z] = proj(e.lat, e.lon), a = 0
  if (!inBounds(x, z, 4)) continue
  if (['bus', 'signal', 'hydrant'].includes(t)) {
    const c = curb(x, z, t === 'signal' ? 1.0 : 0.9)
    if (!c) continue
    // 紅綠燈節點在路口正中央，往路口的一角挪
    x = c.x + (t === 'signal' ? c.ux * 5 : 0); z = c.z + (t === 'signal' ? c.uz * 5 : 0); a = c.a
  }
  for (let k = 0; k < 6 && (inBuilding(x, z, 0.5) || npcNear(x, z, 1.2) || pGrid.near(x, z, 1.5).some(o => Math.hypot(o.x - x, o.z - z) < 1.5)); k++) { x += Math.cos(k * 1.9) * 1.6; z += Math.sin(k * 1.9) * 1.6 }
  if (inBuilding(x, z, 0.3)) continue
  props.push(pGrid.addPt(x, z, { t, name: e.tags.name || '', x: round1(x), z: round1(z), a: Math.round(a * 100) / 100 }))
}

// ---- 路邊成排機車（裝飾，位置為程序化）----
const scooters = []
const busy = (x, z, d) => npcNear(x, z, d) || pGrid.near(x, z, d).some(o => Math.hypot(o.x - x, o.z - z) < d) || lGrid.near(x, z, d).some(l => Math.hypot(l[0] - x, l[1] - z) < d)
for (const r of roads) {
  if (!['main', 'street'].includes(r.kind)) continue
  for (const side of [1, -1]) {
    let left = 0, gap = 6 + rand() * 20
    for (let i = 0; i < r.pts.length - 1; i++) {
      const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], len = Math.hypot(bx - ax, bz - az)
      if (len < 0.5) continue
      const ux = (bx - ax) / len, uz = (bz - az) / len, nx = -uz * side, nz = ux * side
      for (let d = 0; d < len; d += 0.78) {
        if (left <= 0) { gap -= 0.78; if (gap <= 0) { left = 2 + Math.floor(rand() * (r.kind === 'main' ? 9 : 5)); gap = 10 + rand() * (r.kind === 'main' ? 20 : 60) } continue }
        left--
        const x = ax + ux * d + nx * (r.width / 2 + 0.55), z = az + uz * d + nz * (r.width / 2 + 0.55)
        if (!inBounds(x, z, 4) || inBuilding(x, z, 0.4) || onBank(x, z, 0.5) || busy(x, z, 1.1) || segGrid.near(x, z, 1).some(s => s.r !== r && s.r.kind !== 'walk' && s.r.kind !== 'zebra' && nearestOnSeg(x, z, s.a[0], s.a[1], s.b[0], s.b[1])[0] < s.r.width / 2 + 0.6)) continue
        scooters.push([round1(x), round1(z), Math.round((Math.atan2(nx, nz) + (rand() - 0.5) * 0.25) * 100) / 100, Math.floor(rand() * 8)])
      }
    }
  }
}
// ---- 停車場裡的汽車（裝飾）----
const cars = []
for (const a of areas.filter(a => a.kind === 'parking')) {
  const [x, z, X, Z] = bbox(a.outline)
  let ang = 0, longest = 0
  a.outline.forEach((p, i) => { const q = a.outline[(i + 1) % a.outline.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l > longest) { longest = l; ang = Math.atan2(q[0] - p[0], q[1] - p[1]) } })
  const n = Math.min(40, Math.round(Math.abs(area(a.outline)) / 45))
  for (let i = 0, tries = 0; i < n && tries < n * 15; tries++) {
    const px = x + rand() * (X - x), pz = z + rand() * (Z - z)
    if (![[0, 0], [1.6, 0], [-1.6, 0], [0, 1.6], [0, -1.6]].every(([dx, dz]) => pip(a.outline, px + dx, pz + dz)) || inBuilding(px, pz, 2) || nearRoad(px, pz, 1.2, r => r.kind !== 'lane') || cars.some(c => Math.hypot(c[0] - px, c[1] - pz) < 3.4)) continue
    cars.push([round1(px), round1(pz), Math.round((ang + Math.PI / 2 + (rand() < 0.5 ? Math.PI : 0)) * 100) / 100, Math.floor(rand() * 8)]); i++
  }
}
// ---- 地標造景：上公園圓環的噴水池與鐘塔（依實景照片）----
const features = []
const upper = areas.find(a => a.name === '上公園')
if (upper) { const [cx, cz] = centroid(upper.outline); features.push({ t: 'fountain', x: round1(cx), z: round1(cz) }) }

// ---- 站位（傳送點）：第一個是出生點 ----
const sellers = npcs.filter(n => n.sells)
const med = arr => arr.slice().sort((a, b) => a - b)[Math.floor(arr.length / 2)]
const onRoad = (x, z) => {
  let best = null
  for (const s of segs) {
    if (!['main', 'street'].includes(s.r.kind)) continue
    const n = nearestOnSeg(x, z, s.a[0], s.a[1], s.b[0], s.b[1])
    if (!best || n[0] < best[0]) best = n
  }
  return [round1(best[1]), round1(best[2])]
}
const spots = [['商圈中心', ...onRoad(med(sellers.map(n => n.x)), med(sellers.map(n => n.z)))]]
const wanted = ['頭份市公所', '尚順育樂天地', '尚順廣場', '頭份火車站', '竹南火車站', '頭份運動公園', '永貞宮', '頭份國小', '頭份高中', '建國國中', '上公園', '下公園', '頭份義民廟', '為恭紀念醫院', '黃昏市場', '國光客運頭份站', '徐驤紀念公園', '頭份市立圖書館']
const big = areas.filter(a => a.name && ['park', 'school', 'plaza'].includes(a.kind)).map(a => ({ a, s: Math.abs(area(a.outline)) })).sort((p, q) => q.s - p.s).slice(0, 16)
for (const { a } of big) { const [cx, cz] = centroid(a.outline); if (inBounds(cx, cz, 10) && !wanted.includes(a.name) && !spots.some(s => s[0] === a.name)) spots.push([a.name, ...onRoad(cx, cz)]) }
for (const name of wanted) {
  const e = osm.find(e => e.tags?.name === name && (e.center || e.lat))
  if (!e) continue
  const [x, z] = e.center ? proj(e.center.lat, e.center.lon) : proj(e.lat, e.lon)
  if (!inBounds(x, z, 10)) continue
  spots.push([name, ...onRoad(x, z)])
}

for (let i = spots.length - 1; i > 0; i--) if (!inBounds(spots[i][1], spots[i][2], 4) || inBuilding(spots[i][1], spots[i][2], 0.6) || onBank(spots[i][1], spots[i][2], 0.6)) spots.splice(i, 1)
// 出生點放在舊市區的上公園圓環（找不到就用商家最密集處）
{ const i = spots.findIndex(s => s[0] === '上公園'); if (i > 0) spots.unshift(...spots.splice(i, 1)) }

// ---- 輸出 ----
const rp = pts => pts.map(([x, z]) => [round1(x), round1(z)])
// ---- 街景觀察：data/streetscape/*.json 記錄從街景照片看到的招牌與外牆，有的話蓋掉程序化猜測 ----
const seenDir = path.join(root, 'data/streetscape')
let seenShops = 0, seenBuildings = 0, seenMiss = 0
if (fs.existsSync(seenDir)) {
  const squash = t => t.replace(/\s/g, '')
  for (const f of fs.readdirSync(seenDir).filter(f => f.endsWith('.json')).sort()) {
    const doc = JSON.parse(fs.readFileSync(path.join(seenDir, f), 'utf8'))
    const [ax, az] = doc.center || [0, 0], reach = doc.radius || Infinity
    for (const s of doc.shops || []) {
      const npc = s.id ? npcs.find(n => n.id === s.id) : npcs.filter(n => squash(n.name) === squash(s.name) && Math.hypot(n.x - ax, n.z - az) < reach).sort((a, b) => Math.hypot(a.x - ax, a.z - az) - Math.hypot(b.x - ax, b.z - az))[0]
      if (!npc) { seenMiss++; continue }
      if (s.sign) { npc.seen = { bg: s.sign.bg, fg: s.sign.fg, v: s.sign.vertical ? 1 : 0, ...(s.sign.vbg ? { vbg: s.sign.vbg, vfg: s.sign.vfg } : {}), y: s.year }; seenShops++ }
      const b = wallOf.get(npc)
      if (b && s.building && !b.seen) {
        if (s.building.floors) { b.top = round1(s.building.floors * 3.3 + 0.6); b.est = false }
        if (s.building.tint) b.tint = s.building.tint
        if (s.building.style != null && s.building.style >= 0) b.style = s.building.style
        b.seen = true; seenBuildings++
      }
    }
  }
  for (const [npc, b] of wallOf) if (npc.sign) npc.wallTop = b.top
}
console.log(`街景觀察：商家招牌 ${seenShops} 家、建物外觀 ${seenBuildings} 棟（另有 ${seenMiss} 筆對不到商家）｜有招牌的商家 ${npcs.filter(n => n.sign).length} / ${npcs.length}`)

// ---- 地形：實際高程（data/raw/dem.json，tools/fetch-dem.mjs 產生）平滑後輸出，以出生點為 0 ----
// 原始資料約 30 m 解析度且含建物高度的雜訊，所以先做平滑；河道另外由網站端沿水系往下挖。
let terrain = null
{
  const f = path.join(root, 'data/raw/dem.json')
  if (fs.existsSync(f)) {
    const d = JSON.parse(fs.readFileSync(f, 'utf8'))
    let h = Float64Array.from(d.h)
    const R = 3
    for (let pass = 0; pass < 3; pass++) {
      const t = new Float64Array(h.length)
      for (let j = 0; j < d.nz; j++) for (let i = 0; i < d.nx; i++) { let sum = 0, n = 0; for (let k = -R; k <= R; k++) { const q = i + k; if (q >= 0 && q < d.nx) { sum += h[j * d.nx + q]; n++ } } t[j * d.nx + i] = sum / n }
      for (let j = 0; j < d.nz; j++) for (let i = 0; i < d.nx; i++) { let sum = 0, n = 0; for (let k = -R; k <= R; k++) { const q = j + k; if (q >= 0 && q < d.nz) { sum += t[q * d.nx + i]; n++ } } h[j * d.nx + i] = sum / n }
    }
    const sp = spots[0], at = (x, z) => h[Math.round((z - d.z0) / d.step) * d.nx + Math.round((x - d.x0) / d.step)]
    const base = at(sp[1], sp[2])
    terrain = { x0: d.x0, z0: d.z0, step: d.step, nx: d.nx, nz: d.nz, base: round1(base), source: d.source, h: Array.from(h, v => Math.round((v - base) * 10)) }
    const lo = Math.min(...terrain.h) / 10, hi = Math.max(...terrain.h) / 10
    console.log(`地形 ${d.nx}×${d.nz} 格｜出生點海拔 ${base.toFixed(1)} m｜相對高度 ${lo} ～ ${hi} m`)
  }
}

// 店員 → 所在建物的索引（進入建物時，店員會出現在室內）
{ const idx = new Map(buildings.map((b, i) => [b, i])); for (const [npc, b] of wallOf) if (idx.has(b)) npc.bi = idx.get(b) }

// ---- 店員進店：在所屬建物的一樓牆面開一個店口，店員站在店口裡面；攤販留在路邊並配一台餐車 ----
const VENDOR = /攤|餐車|行動|車輪餅|車輪燒|雞蛋糕|紅豆餅|地瓜球|蔥油餅|蔥抓餅|鹹酥雞|鹽酥雞|臭豆腐|滷味|香腸|烤玉米|胡椒餅|飯糰|甜甜圈|豆花/
{
  const pipO = (o, x, z) => { let c = false; for (let i = 0, j = o.length - 1; i < o.length; j = i++) { const [xi, zi] = o[i], [xj, zj] = o[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c } return c }
  const NO_OPEN = new Set(['pef814de9'])   // 店口會朝向走不到的封閉天井（check-world 回報），改在門外擺攤位
  const taken = new Map()   // 建物 → 每個邊已用掉的區間
  let inShop = 0, carts = 0, outside = 0
  for (const npc of npcs) {
    if (npc.cat === 'streetfood' || (VENDOR.test(npc.name) && ['restaurant', 'variety_store', 'service', 'supermarket', 'beverages', 'cafe'].includes(npc.cat) && !/店$|館|居酒屋|專賣/.test(npc.name))) {
      npc.cart = 1; delete npc.sign; delete npc.sf; delete npc.wallTop; carts++; continue
    }
    const b = wallOf.get(npc)
    if (!b || !npc.sign) { outside++; continue }
    if (NO_OPEN.has(npc.id)) { npc.cart = 2; delete npc.sign; delete npc.sf; delete npc.wallTop; outside++; continue }
    const o = b.outline, n = o.length
    let area = 0
    for (let k = 0; k < n; k++) { const p = o[k], q = o[(k + 1) % n]; area += p[0] * q[1] - q[0] * p[1] }
    const sgn = area > 0 ? 1 : -1
    // 候選邊：先是招牌所在的那一面，其次臨路面，再來由長到短
    const edges = o.map((p, e) => { const q = o[(e + 1) % n], len = Math.hypot(q[0] - p[0], q[1] - p[1]), [d, , , t] = nearestOnSeg(npc.sign[0], npc.sign[1], p[0], p[1], q[0], q[1]); return { e, p, q, len, d, t } })
    const home = edges.reduce((a, c) => c.d < a.d ? c : a)
    const fr = new Set(b.fronts || [])
    const order = [home, ...edges.filter(c => c !== home).sort((a, c) => (fr.has(c.e) ? 0 : 1) - (fr.has(a.e) ? 0 : 1) || c.len - a.len)]
    const used = taken.get(b) || taken.set(b, new Map()).get(b)
    let done = false
    for (const E of order) {
      if (E.len < 2.6) continue
      const ux = (E.q[0] - E.p[0]) / E.len, uz = (E.q[1] - E.p[1]) / E.len, ox = uz * sgn, oz = -ux * sgn
      const w = Math.min(3.2, E.len - 0.7), list = used.get(E.e) || used.set(E.e, []).get(E.e)
      const want = E === home ? Math.hypot(npc.sign[0] - E.p[0], npc.sign[1] - E.p[1]) : E.len / 2
      const slots = []
      for (let c = 0.35 + w / 2; c <= E.len - 0.35 - w / 2 + 1e-6; c += 0.5) slots.push(c)
      slots.sort((a, c) => Math.abs(a - want) - Math.abs(c - want))
      for (const c of slots) {
        if (list.some(([a, z]) => c - w / 2 < z + 0.4 && c + w / 2 > a - 0.4)) continue
        // 店口要完全落在這棟樓裡面，深度 1.5～2.8 m
        let dep = 0
        for (const d of [2.8, 2.2, 1.8, 1.5]) {
          if ([-w / 2, 0, w / 2].every(s => [0.4, d + 0.25].every(dd => pipO(o, E.p[0] + ux * (c + s) - ox * dd, E.p[1] + uz * (c + s) - oz * dd)))) { dep = d; break }
        }
        if (!dep) continue
        // 店口外面要站得到人（不是緊貼另一棟樓）
        const fx = E.p[0] + ux * c + ox * 1.0, fz = E.p[1] + uz * c + oz * 1.0
        if (inBuilding(fx, fz, 0.5) || [2.5, 4, 6, 8].some(k => inBuilding(E.p[0] + ux * c + ox * k, E.p[1] + uz * c + oz * k, 0.4))) continue
        list.push([c - w / 2, c + w / 2])
        const cx = E.p[0] + ux * c, cz = E.p[1] + uz * c, back = Math.min(dep - 0.55, 1.35)
        npc.open = { e: E.e, a: Math.round((c - w / 2) * 100) / 100, b: Math.round((c + w / 2) * 100) / 100, d: dep }
        npc.x = Math.round((cx - ox * back) * 100) / 100; npc.z = Math.round((cz - oz * back) * 100) / 100
        npc.face = Math.round(Math.atan2(ox, oz) * 100) / 100; delete npc.sf
        npc.sign = [Math.round((cx + ox * 0.12) * 100) / 100, Math.round((cz + oz * 0.12) * 100) / 100]
        done = true; break
      }
      if (done) break
    }
    if (done) inShop++
    else { npc.cart = 2; delete npc.sign; delete npc.sf; delete npc.wallTop; outside++ }   // 這棟樓擺不下店口：在門外擺攤位
  }
  console.log(`店員進店 ${inShop}｜攤販餐車 ${carts}｜留在戶外 ${outside}`)
}
const world = {
  version: 1, format: 'toufen-osm-1', name: '頭份市區',
  note: '座標單位公尺，X 向東、Z 向南、Y 向上。道路來自 OpenStreetMap；建物輪廓與商家來自 Overture Maps；src 為 gen 的建物與樹木是程序化補全；樓高多為推估；商品與價格為示意。',
  source: { data: 'OpenStreetMap contributors (ODbL); Overture Maps Foundation ' + overture.release + ' (buildings ODbL, places CDLA-Permissive-2.0)', bbox: BOX, fetched: '2026-12-27' },
  player: { height: 1.8, radius: 0.35 },
  bounds,
  roads: roads.map(r => ({ name: r.name, hw: r.hw, kind: r.kind, width: r.width, pts: rp(r.pts) })),
  viaduct: viaduct.map(v => ({ kind: v.kind, top: v.top, outline: rp(v.outline) })),
  props, scooters, cars, features,
  addrs: addrs.map(([x, z, t]) => [Math.round(x), Math.round(z), t]),
  water: water.map(w => ({ name: w.name, width: w.width, pts: rp(w.pts) })),
  areas: areas.map(a => ({ name: a.name, kind: a.kind, outline: rp(a.outline) })),
  ...(terrain ? { terrain } : {}),
  buildings: buildings.map(b => ({ name: b.name, src: b.src, top: round1(b.top), tint: b.tint, roof: b.roof, style: b.style || 0, ...(b.shed ? { shed: b.shed } : {}), ...(b.seen ? { seen: 1 } : {}), ...(b.note ? { note: b.note } : {}), kind: b.kind, win: b.win, ...(b.fronts.length ? { fronts: b.fronts } : {}), outline: rp(b.outline) })),
  lamps,
  trees: trees.map(([x, z, v, s]) => [round1(x), round1(z), v, Math.round(s * 100) / 100]),
  npcs, spots,
}
fs.mkdirSync(path.join(root, 'site'), { recursive: true })
fs.writeFileSync(path.join(root, 'data/world.json'), JSON.stringify(world))
fs.writeFileSync(path.join(root, 'site/world.js'), '// 由 tools/build-world.mjs 產生，請勿手改\nwindow.WORLD=' + JSON.stringify(world) + '\n')

// 平面規劃圖：北向上，由真實座標畫出
const W = bounds.X - bounds.x, H = bounds.Z - bounds.z
const pl = pts => pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ')
const AREA_FILL = { park: '#b7d7a0', parking: '#d6d6d6', school: '#ead9b8', farm: '#cfe0a6', plaza: '#e6dcc8', dirt: '#d8c3a0' }
let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${bounds.x} ${bounds.z} ${W} ${H}" width="${W * 1.4}" height="${H * 1.4}" font-family="sans-serif">`
svg += `<rect x="${bounds.x}" y="${bounds.z}" width="${W}" height="${H}" fill="#f1ede3"/>`
for (const a of world.areas) svg += `<polygon points="${pl(a.outline)}" fill="${AREA_FILL[a.kind]}"/>`
for (const w of world.water) svg += `<polyline points="${pl(w.pts)}" fill="none" stroke="#8cc3e0" stroke-width="${w.width}" stroke-linecap="round"/>`
for (const r of world.roads) svg += `<polyline points="${pl(r.pts)}" fill="none" stroke="${r.kind === 'motorway' ? '#c9a45c' : r.kind === 'walk' ? '#d8d0c0' : '#ffffff'}" stroke-width="${r.width}" stroke-linecap="round" stroke-linejoin="round"/>`
for (const b of world.buildings) svg += `<polygon points="${pl(b.outline)}" fill="${b.src === 'gen' ? '#d9d2c6' : b.src === 'osm' ? '#8a7f72' : '#aaa093'}"/>`
for (const n of world.npcs) svg += `<circle cx="${n.x}" cy="${n.z}" r="3" fill="${n.sells ? '#e0452f' : '#3b6fd8'}"/>`
world.spots.forEach(([name, x, z], i) => { svg += `<circle cx="${x}" cy="${z}" r="6" fill="none" stroke="#111" stroke-width="1.5"/><text x="${x + 8}" y="${z + 4}" font-size="11">${i + 1} ${name}</text>` })
svg += `<path d="M${bounds.x + 20} ${bounds.Z - 20}h100" stroke="#111" stroke-width="2"/><text x="${bounds.x + 20}" y="${bounds.Z - 26}" font-size="11">100 m</text>`
svg += `<text x="${bounds.X - 20}" y="${bounds.z + 30}" font-size="16" text-anchor="end">N ↑</text></svg>`
fs.writeFileSync(path.join(root, 'data/plan.svg'), svg)

console.log(`門牌 ${addrs.length}｜用門牌定位的商家 ${doors}｜街道設施 ${props.length}｜高架段 ${viaduct.filter(v => v.kind === 'bridge').length}、路堤段 ${viaduct.filter(v => v.kind === 'bank').length}｜森林樹 ${forestTrees}`)
console.log(`機車 ${scooters.length}｜汽車 ${cars.length}｜造景 ${features.length}`)
console.log(`捨棄壓到馬路的輪廓 ${dropped}｜併入 OSM 的商家 ${merged}｜排不進人行道的商家 ${unplaced}｜路燈 ${lamps.length}`)
console.log(`範圍 ${W}×${H} m｜道路 ${roads.length}｜建物 ${buildings.length}（Overture ${osmCount}、補全 ${buildings.length - osmCount}）｜樹 ${trees.length}｜NPC ${npcs.length}（販售 ${sellers.length}）｜站位 ${spots.length}`)
