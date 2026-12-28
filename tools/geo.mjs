// 共用幾何工具：平面座標以公尺為單位，X 向東、Z 向南（沿用 hd2d-world-builder 的資料約定）

export function rng(seed) {
  let s = (seed >>> 0) || 1
  return () => {
    s ^= s << 13; s >>>= 0
    s ^= s >>> 17
    s ^= s << 5; s >>>= 0
    return s / 4294967296
  }
}

export function hash(str) {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}

export function area(poly) {
  let a = 0
  for (let i = 0; i < poly.length; i++) {
    const [x1, z1] = poly[i], [x2, z2] = poly[(i + 1) % poly.length]
    a += x1 * z2 - x2 * z1
  }
  return a / 2
}

export function pip(poly, x, z) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j]
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside
  }
  return inside
}

export function bbox(poly) {
  let x = Infinity, z = Infinity, X = -Infinity, Z = -Infinity
  for (const [px, pz] of poly) { x = Math.min(x, px); z = Math.min(z, pz); X = Math.max(X, px); Z = Math.max(Z, pz) }
  return [x, z, X, Z]
}

// 點到線段的最近點，回傳 [距離, 最近點x, 最近點z, t]
export function nearestOnSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz
  const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2)) : 0
  const qx = ax + dx * t, qz = az + dz * t
  return [Math.hypot(px - qx, pz - qz), qx, qz, t]
}

function segCross(a, b, c, d) {
  const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
  const o1 = o(a, b, c), o2 = o(a, b, d), o3 = o(c, d, a), o4 = o(c, d, b)
  return o1 * o2 < 0 && o3 * o4 < 0
}

export function polysIntersect(p, q) {
  const [ax, az, aX, aZ] = bbox(p), [bx, bz, bX, bZ] = bbox(q)
  if (aX < bx || bX < ax || aZ < bz || bZ < az) return false
  for (let i = 0; i < p.length; i++)
    for (let j = 0; j < q.length; j++)
      if (segCross(p[i], p[(i + 1) % p.length], q[j], q[(j + 1) % q.length])) return true
  return pip(q, p[0][0], p[0][1]) || pip(p, q[0][0], q[0][1])
}

export const round1 = v => Math.round(v * 10) / 10

// 均勻網格空間索引：大範圍資料下，把「附近有沒有東西」的查詢從掃全部改成只看鄰近格子
export class Grid {
  constructor(cell = 40) { this.cell = cell; this.map = new Map() }
  addBox(x, z, X, Z, item) {
    const c = this.cell
    for (let i = Math.floor(x / c); i <= Math.floor(X / c); i++) for (let j = Math.floor(z / c); j <= Math.floor(Z / c); j++) {
      const k = i * 100003 + j; let a = this.map.get(k); if (!a) this.map.set(k, a = []); a.push(item)
    }
    return item
  }
  addPt(x, z, item) { return this.addBox(x, z, x, z, item) }
  // 回傳方框範圍內格子裡的所有項目（跨格的項目可能重複出現）
  box(x, z, X, Z) {
    const c = this.cell, out = []
    for (let i = Math.floor(x / c); i <= Math.floor(X / c); i++) for (let j = Math.floor(z / c); j <= Math.floor(Z / c); j++) { const a = this.map.get(i * 100003 + j); if (a) for (const it of a) out.push(it) }
    return out
  }
  near(x, z, r) { return this.box(x - r, z - r, x + r, z + r) }
}
