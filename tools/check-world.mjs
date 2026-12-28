// 通行檢查：從出生點以 1 m 網格展開，確認每個站位都能走到、每位商家 NPC 都走得到對話距離內。
// 用法：node tools/check-world.mjs
// 這是資料檢查，不能代替實際在瀏覽器裡試走。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { pip, bbox } from './geo.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const w = JSON.parse(fs.readFileSync(path.join(root, 'data/world.json'), 'utf8'))
const { bounds: B, player } = w
const CELL = 20, cols = Math.ceil((B.X - B.x) / CELL), rows = Math.ceil((B.Z - B.z) / CELL)
const grid = Array.from({ length: cols * rows }, () => [])
for (const b of [...w.buildings, ...(w.viaduct || []).filter(v => v.kind === 'bank')]) {
  const [x, z, X, Z] = bbox(b.outline)
  for (let c = Math.max(0, Math.floor((x - B.x - 1) / CELL)); c <= Math.min(cols - 1, Math.floor((X - B.x + 1) / CELL)); c++)
    for (let r = Math.max(0, Math.floor((z - B.z - 1) / CELL)); r <= Math.min(rows - 1, Math.floor((Z - B.z + 1) / CELL)); r++) grid[r * cols + c].push(b)
}
const solid = (x, z) => {
  if (x <= B.x + 1 || x >= B.X - 1 || z <= B.z + 1 || z >= B.Z - 1) return true
  const cell = grid[Math.floor((z - B.z) / CELL) * cols + Math.floor((x - B.x) / CELL)]
  return cell.some(b => pip(b.outline, x, z))
}
const R = player.radius, D = R * Math.SQRT1_2
const RING = [[0, 0], [R, 0], [-R, 0], [0, R], [0, -R], [D, D], [D, -D], [-D, D], [-D, -D]]
const stand = (x, z) => !RING.some(([dx, dz]) => solid(x + dx, z + dz))

const NX = B.X - B.x, NZ = B.Z - B.z
const reach = new Uint8Array(NX * NZ)
const idx = (x, z) => (Math.round(z) - B.z) * NX + (Math.round(x) - B.x)
const [, sx, sz] = w.spots[0]
const fails = []
if (!stand(sx, sz)) fails.push('出生點站不住')
const queue = [[Math.round(sx), Math.round(sz)]]
reach[idx(sx, sz)] = 1
let count = 0
while (queue.length) {
  const [x, z] = queue.pop(); count++
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = x + dx, nz = z + dz
    if (nx <= B.x || nx >= B.X || nz <= B.z || nz >= B.Z) continue
    const i = idx(nx, nz)
    if (reach[i] || !stand(nx, nz) || !stand(x + dx / 2, z + dz / 2)) continue
    reach[i] = 1; queue.push([nx, nz])
  }
}
const near = (x, z, d) => {
  for (let dx = -d; dx <= d; dx++) for (let dz = -d; dz <= d; dz++) {
    const px = Math.round(x) + dx, pz = Math.round(z) + dz
    if (px > B.x && px < B.X && pz > B.z && pz < B.Z && Math.hypot(px - x, pz - z) <= d && reach[idx(px, pz)]) return true
  }
  return false
}
for (const [name, x, z] of w.spots) {
  if (!stand(x, z)) fails.push(`站位「${name}」卡在建物裡`)
  else if (!near(x, z, 1)) fails.push(`站位「${name}」從出生點走不到`)
}
for (const n of w.npcs) {
  if (n.open) {
    // 店裡的店員：人在建物內，店口外 3 m 內要走得到
    if (!solid(n.x, n.z)) fails.push(`NPC「${n.name}」有店口卻不在建物裡`)
    else if (!near(n.x + Math.sin(n.face) * 2.4, n.z + Math.cos(n.face) * 2.4, 2)) fails.push(`NPC「${n.name}」的店口外面走不到`)
  } else if (solid(n.x, n.z)) fails.push(`NPC「${n.name}」站在建物裡`)
  else if (!near(n.x, n.z, 2)) fails.push(`NPC「${n.name}」走不到對話距離（2 m）內`)
  if (n.sells && !n.goods.length) fails.push(`NPC「${n.name}」標記為販售但沒有商品`)
}
const ids = new Set(w.npcs.map(n => n.id))
if (ids.size !== w.npcs.length) fails.push('NPC id 重複')

console.log(`可走格數 ${count}（約 ${(count / (NX * NZ) * 100).toFixed(0)}% 面積）｜站位 ${w.spots.length}｜NPC ${w.npcs.length}`)
if (fails.length) { console.error('未通過：\n- ' + fails.join('\n- ')); process.exit(1) }
console.log('通過：所有站位與 NPC 都可從出生點走到')
