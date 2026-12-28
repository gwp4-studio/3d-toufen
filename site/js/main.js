// 走讀頭份：由 world.js（OSM 轉出的世界資料）建出可走的像素風 3D 街區。
// 3D 場景 + 像素看板角色 + 斜俯視鏡頭 + 移軸景深，概念取自 hd2d-world-builder。
(() => {
  const T = window.THREE, W = window.WORLD, S = window.Sprites
  const $ = id => document.getElementById(id)
  const B = W.bounds, R = W.player.radius
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

  // ---------- 存檔 ----------
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d } catch { return d } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* 無痕模式等情況就不存 */ } },
  }
  const AV = {
    skin: ['f7dcc0', 'f4d2b0', 'e9be96', 'd9a67c', 'a9744f'],
    hair: ['2b2320', '5b4636', '8a5a3a', 'd8b25a', 'c4483c', '6e6e74', '4a6fd0', 'e58ac0'],
    top: ['d9534f', 'e0a030', '39a36b', '3b7dd8', '8a5bc4', 'e86a9a', '2f9aa8', 'f0f0ea', '4b5563'],
    bottom: ['3a4252', '2d3a4a', '4a3f35', '5a5a62', '6b7fb0', 'c9b28a'],
    accColor: ['e0a030', 'd9534f', '3b7dd8', '39a36b', '4b5563', 'f0f0ea'],
    style: ['短髮', '長髮', '刺蝟頭', '平頭'],
    acc: [['none', '無'], ['cap', '帽子'], ['glasses', '眼鏡'], ['backpack', '背包']],
  }
  const pick = a => a[Math.floor(Math.random() * a.length)]
  const randomAvatar = name => ({ name, skin: pick(AV.skin), hair: pick(AV.hair), top: pick(AV.top), bottom: pick(AV.bottom), accColor: pick(AV.accColor), style: Math.floor(Math.random() * 4), acc: pick(AV.acc)[0] })
  let avatar = Object.assign({ name: '', skin: 'f4d2b0', hair: '2b2320', top: '3b7dd8', bottom: '3a4252', accColor: 'e0a030', style: 0, acc: 'backpack' }, store.get('toufen.avatar', {}))
  let save = Object.assign({ money: 1000, bag: {}, stamps: {} }, store.get('toufen.save', {}))

  // ---------- 碰撞（與 tools/check-world.mjs 同一套規則）----------
  const CELL = 20, cols = Math.ceil((B.X - B.x) / CELL), rows = Math.ceil((B.Z - B.z) / CELL)
  const grid = Array.from({ length: cols * rows }, () => [])
  for (const b of [...W.buildings, ...W.viaduct.filter(v => v.kind === 'bank')]) {
    let x = 1e9, z = 1e9, X = -1e9, Z = -1e9
    for (const [px, pz] of b.outline) { x = Math.min(x, px); z = Math.min(z, pz); X = Math.max(X, px); Z = Math.max(Z, pz) }
    b.box = [x, z, X, Z]
    for (let c = Math.max(0, Math.floor((x - B.x - 1) / CELL)); c <= Math.min(cols - 1, Math.floor((X - B.x + 1) / CELL)); c++)
      for (let r = Math.max(0, Math.floor((z - B.z - 1) / CELL)); r <= Math.min(rows - 1, Math.floor((Z - B.z + 1) / CELL)); r++) grid[r * cols + c].push(b)
  }
  function pip(poly, x, z) {
    let inside = false
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], zi = poly[i][1], xj = poly[j][0], zj = poly[j][1]
      if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside
    }
    return inside
  }
  function solid(x, z) {
    if (x <= B.x + 1 || x >= B.X - 1 || z <= B.z + 1 || z >= B.Z - 1) return true
    const cell = grid[Math.floor((z - B.z) / CELL) * cols + Math.floor((x - B.x) / CELL)]
    for (const b of cell) if (x >= b.box[0] && x <= b.box[2] && z >= b.box[1] && z <= b.box[3] && pip(b.outline, x, z)) return true
    return false
  }
  // 某一點上方的建物高度（沒有建物是 0）：鏡頭用它判斷主角有沒有被樓擋住
  function topAt(x, z) {
    if (x <= B.x + 1 || x >= B.X - 1 || z <= B.z + 1 || z >= B.Z - 1) return 0
    const cell = grid[Math.floor((z - B.z) / CELL) * cols + Math.floor((x - B.x) / CELL)]
    for (const b of cell) if (b.top && x >= b.box[0] && x <= b.box[2] && z >= b.box[1] && z <= b.box[3] && pip(b.outline, x, z)) return b.top
    return 0
  }
  const D = R * Math.SQRT1_2, RING = [[0, 0], [R, 0], [-R, 0], [0, R], [0, -R], [D, D], [D, -D], [-D, D], [-D, -D]]
  let npcBlocks = () => false
  let inside = null   // 在室內時是 { ok(x,z), ... }，碰撞改用房間自己的範圍
  function stand(x, z) {
    if (inside) return inside.ok(x, z)
    for (const [dx, dz] of RING) if (solid(x + dx, z + dz)) return false
    if (npcBlocks(x, z)) return false
    return true
  }
  function findStand(x, z) {
    for (let r = 0; r <= 30; r += 0.5) for (let a = 0; a < 16; a++) {
      const px = x + Math.cos(a * Math.PI / 8) * r, pz = z + Math.sin(a * Math.PI / 8) * r
      if (stand(px, pz)) return [px, pz]
      if (!r) break
    }
    return null
  }

  // ---------- 繪製用小工具 ----------
  const col = hex => new T.Color('#' + hex.replace('#', ''))

  // ---------- 地形 ----------
  // 高程網格交給頂點著色器：所有材質（含角色看板與陰影）都依所在位置的地形抬升，物件本身的座標維持平面，
  // 所以碰撞、尋路、擺放都不用改。CPU 端只有鏡頭、燈光與主角視線需要用 H() 取同一個高度。
  const TR = W.terrain
  const H = TR ? (x, z) => {
    const fx = Math.min(TR.nx - 1.001, Math.max(0, (x - TR.x0) / TR.step)), fz = Math.min(TR.nz - 1.001, Math.max(0, (z - TR.z0) / TR.step))
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * TR.nx + i
    return ((TR.h[k] * (1 - u) + TR.h[k + 1] * u) * (1 - v) + (TR.h[k + TR.nx] * (1 - u) + TR.h[k + TR.nx + 1] * u) * v) / 10
  } : () => 0
  if (TR) {
    const data = new Uint16Array(TR.nx * TR.nz)
    for (let i = 0; i < data.length; i++) data[i] = T.DataUtils.toHalfFloat(TR.h[i] / 10)
    const tex = new T.DataTexture(data, TR.nx, TR.nz, T.RedFormat, T.HalfFloatType)
    tex.magFilter = tex.minFilter = T.LinearFilter; tex.needsUpdate = true
    // 「是否在畫面內」的判斷也要用抬升後的位置，否則地勢高低差大的地方，角色與招牌會被誤判成畫面外而消失
    const inView = T.Frustum.prototype.intersectsSphere
    T.Frustum.prototype.intersectsSphere = function (sphere) {
      const y = sphere.center.y
      sphere.center.y = y + H(sphere.center.x, sphere.center.z)
      const hit = inView.call(this, sphere)
      sphere.center.y = y
      return hit
    }
    const C = T.ShaderChunk
    C.common += '\nuniform sampler2D uTerrain;\nuniform vec4 uTerrainBox;\nuniform vec2 uTerrainSize;\nfloat terrainY(vec2 xz) { return texture2D(uTerrain, ((xz - uTerrainBox.xy) / uTerrainBox.z + 0.5) / uTerrainSize).r; }\n'
    C.project_vertex = C.project_vertex.replace('mvPosition = modelViewMatrix * mvPosition;', 'mvPosition = modelMatrix * mvPosition;\nmvPosition.y += terrainY(mvPosition.xz);\nmvPosition = viewMatrix * mvPosition;')
    C.worldpos_vertex = C.worldpos_vertex.replace('worldPosition = modelMatrix * worldPosition;', 'worldPosition = modelMatrix * worldPosition;\nworldPosition.y += terrainY(worldPosition.xz);')
    const sp = T.ShaderLib.sprite
    sp.vertexShader = sp.vertexShader.replace('vec4 mvPosition = modelViewMatrix[ 3 ];', 'vec4 wpTerrain = modelMatrix[ 3 ];\nwpTerrain.y += terrainY(wpTerrain.xz);\nvec4 mvPosition = viewMatrix * wpTerrain;')
    if (!sp.vertexShader.includes('wpTerrain')) console.error('地形：看板著色器沒有套用成功')
    for (const lib of Object.values(T.ShaderLib)) { lib.uniforms.uTerrain = { value: tex }; lib.uniforms.uTerrainBox = { value: new T.Vector4(TR.x0, TR.z0, TR.step, 0) }; lib.uniforms.uTerrainSize = { value: new T.Vector2(TR.nx, TR.nz) } }
  }
  class Geo {
    constructor() { this.p = []; this.n = []; this.c = []; this.u = []; this.i = [] }
    v(x, y, z, nx, ny, nz, c, u = 0, v = 0) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.c.push(c.r, c.g, c.b); this.u.push(u, v); return this.p.length / 3 - 1 }
    tri(a, b, c) { this.i.push(a, b, c) }
    // 朝上的面：依實際座標決定繞向，避免雙面材質把法線翻到背面而變黑
    up(a, b, c) {
      const P = this.p, ny = (P[b * 3 + 2] - P[a * 3 + 2]) * (P[c * 3] - P[a * 3]) - (P[b * 3] - P[a * 3]) * (P[c * 3 + 2] - P[a * 3 + 2])
      ny >= 0 ? this.i.push(a, b, c) : this.i.push(a, c, b)
    }
    quad(a, b, c, d) { this.i.push(a, b, c, a, c, d) }
    mesh(mat) {
      const g = new T.BufferGeometry()
      g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3))
      g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3))
      g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3))
      g.setAttribute('uv', new T.Float32BufferAttribute(this.u, 2))
      g.setIndex(this.i)
      // 上傳到顯示卡後就把記憶體裡的副本放掉（大範圍地圖的頂點很多）
      for (const k of ['position', 'normal', 'color', 'uv']) g.getAttribute(k).onUpload(function () { this.array = null })
      g.computeBoundingSphere(); g.computeBoundingBox()
      this.p = []; this.n = []; this.c = []; this.u = []; this.i = []
      return new T.Mesh(g, mat)
    }
    // 平貼地面的帶狀（道路、水道）
    ribbon(pts, width, y, c) {
      const h = width / 2
      for (let i = 0; i < pts.length; i++) {
        const [x, z] = pts[i]
        if (i) {
          const [ax, az] = pts[i - 1], len = Math.hypot(x - ax, z - az)
          if (len > 0.01) this.ribbonSeg(ax, az, x, z, width, y, c)
        }
        const o = this.v(x, y, z, 0, 1, 0, c), ring = []
        for (let k = 0; k < 10; k++) ring.push(this.v(x + Math.cos(k * Math.PI / 5) * h, y, z + Math.sin(k * Math.PI / 5) * h, 0, 1, 0, c))
        for (let k = 0; k < 10; k++) this.up(o, ring[k], ring[(k + 1) % 10])
      }
    }
    // 沿折線偏移一段距離畫細線；dash 給 [實線長, 間隔] 就畫成虛線
    stripe(pts, offset, width, y, c, dash) {
      let carry = 0
      for (let i = 1; i < pts.length; i++) {
        const [ax, az] = pts[i - 1], [bx, bz] = pts[i], len = Math.hypot(bx - ax, bz - az)
        if (len < 0.2) continue
        const ux = (bx - ax) / len, uz = (bz - az) / len, ox = -uz * offset, oz = ux * offset
        const piece = (s0, s1) => this.ribbonSeg(ax + ux * s0 + ox, az + uz * s0 + oz, ax + ux * s1 + ox, az + uz * s1 + oz, width, y, c)
        if (!dash) { piece(0, len); continue }
        let d = -carry
        for (; d < len; d += dash[0] + dash[1]) piece(Math.max(0, d), Math.min(len, d + dash[0]))
        carry = len - (d - dash[0] - dash[1])
        carry = carry % (dash[0] + dash[1])
      }
    }
    ribbonSeg(ax, az, bx, bz, width, y, c) {
      const len = Math.hypot(bx - ax, bz - az); if (len < 0.01) return
      if (len > 12) { const n = Math.ceil(len / 10); for (let k = 0; k < n; k++) this.ribbonSeg(ax + (bx - ax) * k / n, az + (bz - az) * k / n, ax + (bx - ax) * (k + 1) / n, az + (bz - az) * (k + 1) / n, width, y, c); return }
      const nx = -(bz - az) / len * width / 2, nz = (bx - ax) / len * width / 2
      const q = [this.v(ax + nx, y, az + nz, 0, 1, 0, c), this.v(bx + nx, y, bz + nz, 0, 1, 0, c), this.v(bx - nx, y, bz - nz, 0, 1, 0, c), this.v(ax - nx, y, az - nz, 0, 1, 0, c)]
      this.up(q[0], q[1], q[2]); this.up(q[0], q[2], q[3])
    }
    // 水平多邊形（屋頂、公園）
    poly(outline, y, c, uv = 8, fine = false) {
      const base = this.p.length / 3
      for (const [x, z] of outline) this.v(x, y, z, 0, 1, 0, c, x / uv, z / uv)
      const tris = T.ShapeUtils.triangulateShape(outline.map(p => new T.Vector2(p[0], p[1])), [])
      if (!fine) { for (const f of tris) this.up(base + f[0], base + f[1], base + f[2]); return }
      // 大片的地面圖層（公園、停車場）切成小三角形，才能貼著地形
      const P = this.p, mid = new Map()
      const half = (a, b) => { const k = a < b ? a * 1e7 + b : b * 1e7 + a; let m = mid.get(k); if (m === undefined) { const x = (P[a * 3] + P[b * 3]) / 2, z = (P[a * 3 + 2] + P[b * 3 + 2]) / 2; mid.set(k, m = this.v(x, y, z, 0, 1, 0, c, x / uv, z / uv)) } return m }
      const d2 = (a, b) => (P[a * 3] - P[b * 3]) ** 2 + (P[a * 3 + 2] - P[b * 3 + 2]) ** 2
      const split = (a, b, d, depth) => {
        if (depth > 5 || Math.max(d2(a, b), d2(b, d), d2(d, a)) < 400) { this.up(a, b, d); return }
        const ab = half(a, b), bd = half(b, d), da = half(d, a)
        split(a, ab, da, depth + 1); split(ab, b, bd, depth + 1); split(da, bd, d, depth + 1); split(ab, bd, da, depth + 1)
      }
      for (const f of tris) split(base + f[0], base + f[1], base + f[2], 0)
    }
    // 長方體（室內家具、櫃台）：不畫底面
    box(cx, cz, w, d, y0, y1, c) {
      const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, side = c.clone().multiplyScalar(0.82)
      this.face([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], [0, 1, 0], c)
      this.face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], side)
      this.face([[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], [0, 0, -1], side)
      this.face([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], side)
      this.face([[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], [1, 0, 0], side)
    }
    // 沿折線偏移的直立面（河道護岸）
    fence(pts, offset, y0, y1, c) {
      for (let i = 1; i < pts.length; i++) {
        const [ax, az] = pts[i - 1], [bx, bz] = pts[i], len = Math.hypot(bx - ax, bz - az); if (len < 0.2) continue
        const ux = (bx - ax) / len, uz = (bz - az) / len, ox = -uz * offset, oz = ux * offset, n = Math.ceil(len / 10), s = offset > 0 ? -1 : 1
        for (let k = 0; k < n; k++) {
          const x0 = ax + ux * len * k / n + ox, z0 = az + uz * len * k / n + oz, x1 = ax + ux * len * (k + 1) / n + ox, z1 = az + uz * len * (k + 1) / n + oz
          this.face([[x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0]], [-uz * s, 0, ux * s], c)
        }
      }
    }
    // 單一牆段（個別建模用）：自己給 uv，讓窗戶一格一格對齊牆面
    seg(ax, az, bx, bz, y0, y1, c, nx, nz, flip, u0, u1, v0, v1) {
      const q = [this.v(ax, y0, az, nx, 0, nz, c, u0, v0), this.v(bx, y0, bz, nx, 0, nz, c, u1, v0), this.v(bx, y1, bz, nx, 0, nz, c, u1, v1), this.v(ax, y1, az, nx, 0, nz, c, u0, v1)]
      flip ? this.quad(q[0], q[3], q[2], q[1]) : this.quad(q[0], q[1], q[2], q[3])
    }
    // 任意平面（3 或 4 點）：依指定法線決定繞向
    face(P, n, c) {
      const [a, b, d] = P, cx = (b[1] - a[1]) * (d[2] - a[2]) - (b[2] - a[2]) * (d[1] - a[1]), cy = (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]), cz = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0])
      const ok = cx * n[0] + cy * n[1] + cz * n[2] >= 0, id = P.map(q => this.v(q[0], q[1], q[2], n[0], n[1], n[2], c, q[0] / 2 + q[1] / 2, q[2] / 2 + q[1] / 2))
      for (let k = 1; k + 1 < id.length; k++) ok ? this.i.push(id[0], id[k], id[k + 1]) : this.i.push(id[0], id[k + 1], id[k])
    }
    // 從牆邊向外凸出的長方體（雨遮、陽台）：a→b 是牆邊，(nx,nz) 是朝外方向
    ledge(ax, az, bx, bz, nx, nz, depth, y0, y1, c) {
      const A = [ax + nx * depth, az + nz * depth], B = [bx + nx * depth, bz + nz * depth], len = Math.hypot(bx - ax, bz - az) || 1, ux = (bx - ax) / len, uz = (bz - az) / len
      this.face([[A[0], y0, A[1]], [B[0], y0, B[1]], [B[0], y1, B[1]], [A[0], y1, A[1]]], [nx, 0, nz], c)
      this.face([[ax, y1, az], [bx, y1, bz], [B[0], y1, B[1]], [A[0], y1, A[1]]], [0, 1, 0], c)
      this.face([[ax, y0, az], [A[0], y0, A[1]], [A[0], y1, A[1]], [ax, y1, az]], [-ux, 0, -uz], c)
      this.face([[bx, y0, bz], [B[0], y0, B[1]], [B[0], y1, B[1]], [bx, y1, bz]], [ux, 0, uz], c)
    }
    // 四邊形輪廓上的雙斜屋頂，屋脊沿長邊方向
    gable(o, y, h, c) {
      const L = (a, b) => Math.hypot(o[a][0] - o[b][0], o[a][1] - o[b][1]), k = L(0, 1) >= L(1, 2) ? 0 : 1
      const p = [0, 1, 2, 3].map(j => o[(j + k) % 4]), m1 = [(p[1][0] + p[2][0]) / 2, (p[1][1] + p[2][1]) / 2], m2 = [(p[3][0] + p[0][0]) / 2, (p[3][1] + p[0][1]) / 2]
      const V = (q, yy) => [q[0], yy, q[1]], cx = (m1[0] + m2[0]) / 2, cz = (m1[1] + m2[1]) / 2
      const out = q => { const dx = (q[0] + 0) - cx, dz = q[1] - cz, d = Math.hypot(dx, dz) || 1; return [dx / d * 0.6, 0.8, dz / d * 0.6] }
      const midA = [(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2], midB = [(p[2][0] + p[3][0]) / 2, (p[2][1] + p[3][1]) / 2]
      this.face([V(p[0], y), V(p[1], y), V(m1, y + h), V(m2, y + h)], out(midA), c)
      this.face([V(p[2], y), V(p[3], y), V(m2, y + h), V(m1, y + h)], out(midB), c)
      const dark = c.clone().multiplyScalar(0.8)
      this.face([V(p[1], y), V(p[2], y), V(m1, y + h)], [m1[0] - cx, 0, m1[1] - cz], dark)
      this.face([V(p[3], y), V(p[0], y), V(m2, y + h)], [m2[0] - cx, 0, m2[1] - cz], dark)
    }
    // 沿輪廓拉起牆面，uv 以公尺換算，讓像素貼圖在所有建物上密度一致
    walls(outline, y0, y1, c, uScale, vScale, uOff = 0, vOff = 0) {
      let a = 0
      for (let i = 0; i < outline.length; i++) { const p = outline[i], q = outline[(i + 1) % outline.length]; a += p[0] * q[1] - q[0] * p[1] }
      const s = a > 0 ? 1 : -1
      let run = uOff * uScale
      for (let i = 0; i < outline.length; i++) {
        const [ax, az] = outline[i], [bx, bz] = outline[(i + 1) % outline.length], len = Math.hypot(bx - ax, bz - az)
        if (len < 0.05) continue
        const nx = (bz - az) / len * s, nz = -(bx - ax) / len * s
        const u0 = run / uScale, u1 = (run + len) / uScale, v0 = y0 / vScale + vOff, v1 = y1 / vScale + vOff
        const q = [this.v(ax, y0, az, nx, 0, nz, c, u0, v0), this.v(bx, y0, bz, nx, 0, nz, c, u1, v0), this.v(bx, y1, bz, nx, 0, nz, c, u1, v1), this.v(ax, y1, az, nx, 0, nz, c, u0, v1)]
        s > 0 ? this.quad(q[0], q[3], q[2], q[1]) : this.quad(q[0], q[1], q[2], q[3])   // 讓正面朝外
        run += len
      }
    }
  }
  // 大範圍地圖：幾何依 320 m 方格分塊，讓視野外與遠處的方塊可以整塊略過不畫
  class TiledGeo {
    constructor(size = 320) { this.size = size; this.m = new Map() }
    at(x, z) { const k = Math.floor(x / this.size) * 4099 + Math.floor(z / this.size); let g = this.m.get(k); if (!g) this.m.set(k, g = new Geo()); return g }
    walls(o, ...a) { this.at(o[0][0], o[0][1]).walls(o, ...a) }
    poly(o, ...a) { this.at(o[0][0], o[0][1]).poly(o, ...a) }
    ribbon(p, ...a) { this.at(p[0][0], p[0][1]).ribbon(p, ...a) }
    stripe(p, ...a) { this.at(p[0][0], p[0][1]).stripe(p, ...a) }
    fence(p, ...a) { this.at(p[0][0], p[0][1]).fence(p, ...a) }
    ribbonSeg(ax, az, ...a) { this.at(ax, az).ribbonSeg(ax, az, ...a) }
    meshes(mat) { return [...this.m.values()].filter(g => g.i.length).map(g => g.mesh(mat)) }
  }
  function pixelTex(canvas, repeat = true) {
    const t = new T.CanvasTexture(canvas)
    t.magFilter = T.NearestFilter; t.minFilter = repeat ? T.LinearMipmapLinearFilter : T.NearestFilter
    t.generateMipmaps = repeat; t.colorSpace = T.SRGBColorSpace
    if (repeat) { t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 4 }
    return t
  }
  function lcg(seed) { let s = seed >>> 0 || 1; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296 }
  function canvas(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')); return c }

  // ---------- 場景 ----------
  const scene = new T.Scene()
  const cam = new T.PerspectiveCamera(32, 1, 1, 900)
  let renderer
  try { renderer = new T.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' }) }
  catch (e) { document.body.insertAdjacentHTML('beforeend', '<p style="position:fixed;inset:0;display:grid;place-items:center;z-index:99">這個瀏覽器無法啟用 WebGL，請換一個瀏覽器再試。</p>'); throw e }
  renderer.setPixelRatio(Math.min(1.5, devicePixelRatio))
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap
  $('stage').append(renderer.domElement)
  scene.fog = new T.Fog(0xbfe0ee, 140, 620)
  const hemi = new T.HemisphereLight(0xeef6ff, 0xb9b0a0, 1.5)
  const sun = new T.DirectionalLight(0xfff0d6, 2.2)
  sun.castShadow = true
  Object.assign(sun.shadow.camera, { left: -95, right: 95, top: 95, bottom: -95, near: 1, far: 600 })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.mapSize.setScalar(2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.06
  const lantern = new T.PointLight(0xffc880, 0, 28, 1.6)
  scene.add(hemi, sun, sun.target, lantern)

  // 地面：帶像素雜點的底色
  const groundTex = pixelTex(canvas(64, 64, c => {
    const r = lcg(7)
    c.fillStyle = '#cfc8b8'; c.fillRect(0, 0, 64, 64)
    for (let i = 0; i < 420; i++) { c.fillStyle = ['#c6bfae', '#d6cfc0', '#c9c2b2', '#bdb6a6'][Math.floor(r() * 4)]; c.fillRect(Math.floor(r() * 64), Math.floor(r() * 64), 1 + Math.floor(r() * 2), 1) }
  }))
  groundTex.repeat.set((B.X - B.x + 800) / 8, (B.Z - B.z + 800) / 8)
  // 河道遮罩：水系所在的地面不畫，讓下方挖低的河床露出來（2 m 一格，邊緣由護岸頂蓋住）
  const MASK = 2, waterMask = new T.CanvasTexture(canvas(Math.ceil((B.X - B.x) / MASK), Math.ceil((B.Z - B.z) / MASK), c => {
    c.fillStyle = '#000'; c.fillRect(0, 0, c.canvas.width, c.canvas.height); c.strokeStyle = '#fff'; c.lineCap = c.lineJoin = 'round'
    for (const w of W.water) { c.lineWidth = (w.width + 1.2) / MASK; c.beginPath(); w.pts.forEach(([x, z], i) => c[i ? 'lineTo' : 'moveTo']((x - B.x) / MASK, (z - B.z) / MASK)); c.stroke() }
  }))
  waterMask.flipY = false; waterMask.minFilter = waterMask.magFilter = T.LinearFilter; waterMask.generateMipmaps = false
  const groundMat = new T.MeshLambertMaterial({ map: groundTex })
  groundMat.onBeforeCompile = sh => {
    sh.uniforms.uWaterMask = { value: waterMask }; sh.uniforms.uWaterBox = { value: new T.Vector4(B.x, B.z, B.X - B.x, B.Z - B.z) }
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vGroundXZ;').replace('#include <project_vertex>', '#include <project_vertex>\nvGroundXZ = (modelMatrix * vec4(transformed, 1.0)).xz;')
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vGroundXZ;\nuniform sampler2D uWaterMask;\nuniform vec4 uWaterBox;')
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nvec2 wm = (vGroundXZ - uWaterBox.xy) / uWaterBox.zw;\nif (wm.x > 0.0 && wm.x < 1.0 && wm.y > 0.0 && wm.y < 1.0 && texture2D(uWaterMask, wm).r > 0.5) discard;')
  }
  const GW = B.X - B.x + 800, GH = B.Z - B.z + 800
  const ground = new T.Mesh(new T.PlaneGeometry(GW, GH, Math.ceil(GW / 20), Math.ceil(GH / 20)), groundMat)
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.03; ground.receiveShadow = true
  scene.add(ground)

  // 平貼地面的圖層：不寫入深度、依 renderOrder 疊放，避免彼此閃爍
  const flat = (geo, order) => {
    const mat = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide, depthWrite: false })
    for (const m of geo.meshes(mat)) { m.renderOrder = order; m.receiveShadow = true; scene.add(m) }
  }
  const AREA = { park: '8fbf6a', parking: '9a9c9f', school: 'd9c79e', farm: 'b5cf7a', plaza: 'd8cdb4', dirt: 'c2a67c' }
  const gArea = new TiledGeo(), gWater = new TiledGeo(), gWalkway = new TiledGeo(), gCurb = new TiledGeo(), gRoad = new TiledGeo(), gLine = new TiledGeo()
  for (const a of W.areas) gArea.poly(a.outline, 0.05, col(AREA[a.kind]), 8, true)
  // 河道低於地面：水面下挖，兩側是直立護岸，岸頂一條水泥邊
  const gBank = new TiledGeo(), waterDepth = w => Math.min(3.2, Math.max(1.2, 0.8 + w.width * 0.1))
  for (const w of W.water) {
    const d = waterDepth(w), bank = col('8f948f'), wall = col('7d827e')
    gWater.ribbon(w.pts, w.width + 0.3, -d, col('5aa9d6'))
    gWater.stripe(w.pts, w.width / 2 + 0.8, 1.6, 0.05, bank); gWater.stripe(w.pts, -w.width / 2 - 0.8, 1.6, 0.05, bank)
    gBank.fence(w.pts, w.width / 2, -d - 0.3, 0.05, wall); gBank.fence(w.pts, -w.width / 2, -d - 0.3, 0.05, wall)
  }
  const ROADCOL = { main: '666870', street: '666870', lane: '74767c', walk: 'c9bfa8' }
  const gMark = new TiledGeo(), WHITE = col('eeeeea'), YELLOW = col('e8c84a')
  for (const r of W.roads) {
    if (r.kind === 'walk') gWalkway.ribbon(r.pts, r.width, 0.05, col(ROADCOL.walk))
    else if (r.kind === 'main' || r.kind === 'street') gCurb.ribbon(r.pts, r.width + 3.2, 0.05, col('b9b3a6'))
  }
  for (const kind of ['lane', 'street', 'main']) for (const r of W.roads) if (r.kind === kind) gRoad.ribbon(r.pts, r.width, 0.05, col(ROADCOL[kind]))
  for (const r of W.roads) {
    if (r.kind === 'main') {
      // 黃色雙中線、白色車道虛線與路邊線
      gLine.stripe(r.pts, 0.16, 0.13, 0.05, YELLOW); gLine.stripe(r.pts, -0.16, 0.13, 0.05, YELLOW)
      if (r.width >= 12) { gMark.stripe(r.pts, r.width / 4, 0.14, 0.05, WHITE, [3, 5]); gMark.stripe(r.pts, -r.width / 4, 0.14, 0.05, WHITE, [3, 5]) }
      gMark.stripe(r.pts, r.width / 2 - 0.45, 0.14, 0.05, WHITE); gMark.stripe(r.pts, -r.width / 2 + 0.45, 0.14, 0.05, WHITE)
    } else if (r.kind === 'street' && r.width >= 8) gLine.stripe(r.pts, 0, 0.14, 0.05, YELLOW, [4, 4])
    else if (r.kind === 'zebra') {
      // 斑馬線：沿行人穿越的方向排一條條白槓
      for (let i = 1; i < r.pts.length; i++) {
        const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i], len = Math.hypot(bx - ax, bz - az); if (len < 0.5) continue
        const ux = (bx - ax) / len, uz = (bz - az) / len
        for (let d = 0.3; d + 0.45 < len; d += 0.95) gMark.ribbonSeg(ax + ux * d, az + uz * d, ax + ux * (d + 0.45), az + uz * (d + 0.45), 3.6, 0.05, WHITE)
      }
    }
  }
  // 人行道高出柏油路面：沿主要道路與一般街道兩側做實體的人行道，遇到別條路的路面就斷開
  const SIDE_W = 1.7, SIDE_H = 0.17, roadHash = new Map(), RK = (x, z) => Math.floor(x / 30) * 4099 + Math.floor(z / 30)
  W.roads.forEach((r, ri) => {
    if (r.kind !== 'main' && r.kind !== 'street' && r.kind !== 'lane') return
    for (let i = 1; i < r.pts.length; i++) {
      const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i], seg = { ax, az, bx, bz, w: r.width, ri, curb: r.kind !== 'lane' }
      for (let x = Math.floor((Math.min(ax, bx) - 12) / 30); x <= Math.floor((Math.max(ax, bx) + 12) / 30); x++) for (let z = Math.floor((Math.min(az, bz) - 12) / 30); z <= Math.floor((Math.max(az, bz) + 12) / 30); z++) { const k = x * 4099 + z; (roadHash.get(k) || roadHash.set(k, []).get(k)).push(seg) }
    }
  })
  const segDist = (s, x, z) => { const dx = s.bx - s.ax, dz = s.bz - s.az, t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - s.ax - dx * t, z - s.az - dz * t) }
  const onAsphalt = (x, z, skip) => (roadHash.get(RK(x, z)) || []).some(s => s.ri !== skip && segDist(s, x, z) < s.w / 2 + 0.15)
  // 站在人行道上的高度（角色用）
  const sideY = (x, z) => { let on = false; for (const s of roadHash.get(RK(x, z)) || []) { const d = segDist(s, x, z); if (d < s.w / 2 + 0.05) return 0; if (s.curb && d < s.w / 2 + SIDE_W) on = true } return on ? SIDE_H : 0 }
  const gSide = new TiledGeo(), SIDE_TOP = col('c6c0b3'), SIDE_EDGE = col('a39d92')
  W.roads.forEach((r, ri) => {
    if (r.kind !== 'main' && r.kind !== 'street') return
    for (let i = 1; i < r.pts.length; i++) {
      const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i], len = Math.hypot(bx - ax, bz - az); if (len < 0.5) continue
      const ux = (bx - ax) / len, uz = (bz - az) / len, n = Math.max(1, Math.round(len / 2.5))
      for (const side of [1, -1]) {
        const nx = -uz * side, nz = ux * side, in0 = r.width / 2, mid = in0 + SIDE_W / 2, out = in0 + SIDE_W
        let run = null
        const flush = () => {
          if (!run) return
          const [t0, t1] = run, P = (t, o) => [ax + ux * len * t + nx * o, az + uz * len * t + nz * o], g = gSide.at(ax, az)
          const m = Math.max(1, Math.ceil((t1 - t0) * len / 8))
          for (let k = 0; k < m; k++) {
            const a = t0 + (t1 - t0) * k / m, b = t0 + (t1 - t0) * (k + 1) / m, [mx0, mz0] = P(a, mid), [mx1, mz1] = P(b, mid), [ix0, iz0] = P(a, in0), [ix1, iz1] = P(b, in0), [ox0, oz0] = P(a, out), [ox1, oz1] = P(b, out)
            g.ribbonSeg(mx0, mz0, mx1, mz1, SIDE_W, SIDE_H, SIDE_TOP)
            g.face([[ix0, 0, iz0], [ix1, 0, iz1], [ix1, SIDE_H, iz1], [ix0, SIDE_H, iz0]], [-nx, 0, -nz], SIDE_EDGE)
            g.face([[ox0, 0, oz0], [ox1, 0, oz1], [ox1, SIDE_H, oz1], [ox0, SIDE_H, oz0]], [nx, 0, nz], SIDE_EDGE)
          }
          run = null
        }
        for (let k = 0; k < n; k++) {
          const t = (k + 0.5) / n, x = ax + ux * len * t, z = az + uz * len * t
          const blocked = onAsphalt(x + nx * (in0 + 0.3), z + nz * (in0 + 0.3), ri) || onAsphalt(x + nx * (out - 0.2), z + nz * (out - 0.2), ri)
          if (blocked) flush(); else if (run) run[1] = (k + 1) / n; else run = [k / n, (k + 1) / n]
        }
        flush()
      }
    }
  })
  flat(gArea, 1); flat(gWater, 2); flat(gCurb, 3); flat(gWalkway, 4); flat(gRoad, 5); flat(gLine, 6); flat(gMark, 6)

  // ---------- 建物 ----------
  // 建物不透視；主角被擋住時改畫深色剪影（見 dressHero 的 hero.ghost）
  const lit = opts => new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide, ...opts })
  const glowing = opts => lit({ emissive: 0xffffff, emissiveIntensity: 0, ...opts })
  const wallMats = [0, 1, 2, 3, 4, 5].map(i => { const a = Art.walls(i, 8); return glowing({ map: pixelTex(a.map), emissiveMap: pixelTex(a.glow) }) })
  const shopArt = Art.shops()
  const shopMat = glowing({ map: pixelTex(shopArt.map), emissiveMap: pixelTex(shopArt.glow) })
  const roofMat = lit({ map: pixelTex(Art.roof()) }), tinMat = lit({ map: pixelTex(Art.tin()) }), propMat = lit({})

  const LOT = ['f2ece0', 'dba99c', 'c4c4be', 'e6d3c4', 'd9e2d6', 'c9b9a6', 'ece6d8', 'cf9a8e', 'e3d9c6']
  const AWNING = ['f2b8a8', 'a8c8f2', 'a8e0bc', 'f2dca0', 'f4f4ee', 'cdb8f0', 'a8dce4', 'f0c0a0']
  const gWalls = wallMats.map(() => new TiledGeo()), gShop = new TiledGeo(), gRoof = new TiledGeo(), gTin = new TiledGeo(), gProp = new TiledGeo()
  const rect = (cx, cz, w, d, ang) => [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([x, z]) => [cx + x * Math.cos(ang) - z * Math.sin(ang), cz + x * Math.sin(ang) + z * Math.cos(ang)])
  const ngon = (cx, cz, rad, n) => Array.from({ length: n }, (_, k) => [cx + Math.cos(k / n * Math.PI * 2) * rad, cz + Math.sin(k / n * Math.PI * 2) * rad])
  // 店口：店員所在的建物在一樓牆面開口，裡面是一小間店面（資料在 npc.open）
  const opens = new Map()
  for (const n of W.npcs) if (n.open && n.bi != null) (opens.get(n.bi) || opens.set(n.bi, []).get(n.bi)).push(n.open)
  const FLOOR_Y = 0.17, floorC = col('b9b3a8'), ceilC = col('6f6a66')
  W.buildings.forEach((b, i) => {
    // 個別建模：造型（b.kind）、臨路面（b.fronts）、窗型（b.win）、材質（b.style）都是這一棟自己的
    const r = lcg(i * 7919 + 13), tint = col(b.tint), base = 3.3, st = b.style || 0, o = b.outline, kind = b.kind || 'shop'
    const gw = gWalls[st].at(o[0][0], o[0][1]), gs = gShop.at(o[0][0], o[0][1]), gp = gProp.at(o[0][0], o[0][1]), gt = gTin.at(o[0][0], o[0][1])
    let area = 0
    for (let k = 0; k < o.length; k++) { const p = o[k], q = o[(k + 1) % o.length]; area += p[0] * q[1] - q[0] * p[1] }
    const flip = area > 0, sgn = flip ? 1 : -1
    area = Math.abs(area) / 2
    const fronts = new Set(b.fronts || []), mainFront = b.fronts ? b.fronts[0] : -1
    const vOff = Math.floor(r() * 4) / 4, uShop = Math.floor(r() * 4) / 4, awn = Math.floor(r() * AWNING.length)
    const allSides = kind === 'tower' || kind === 'apt' || kind === 'office' || kind === 'school' || kind === 'house' || kind === 'temple'
    const hasShop = b.top > base + 1 && (kind === 'shop' || kind === 'row' || kind === 'apt' || kind === 'tower')
    const floors = Math.max(1, Math.round((b.top - 0.6) / 3.3))
    // 把一圈輪廓拉成牆：每 4 m 左右一個開間，窗型依這棟樓自己的設定
    const raise = (ring, y0, y1, own) => {
      let ra = 0
      for (let k = 0; k < ring.length; k++) { const p = ring[k], q = ring[(k + 1) % ring.length]; ra += p[0] * q[1] - q[0] * p[1] }
      const flip = ra > 0, sgn = flip ? 1 : -1
      for (let e = 0; e < ring.length; e++) {
        const [ax, az] = ring[e], [bx, bz] = ring[(e + 1) % ring.length], len = Math.hypot(bx - ax, bz - az)
        if (len < 0.05) continue
        const nx = (bz - az) / len * sgn, nz = -(bx - ax) / len * sgn, n = Math.max(1, Math.round(len / 4)), isFront = own && fronts.has(e)
        let yb = y0
        const ops = own ? (opens.get(i) || []).filter(p => p.e === e).sort((p, q) => p.a - q.a) : []
        if (ops.length) {
          // 這面牆有店口：一樓改成一段一段畫，店口留空，裡面補上地板、側牆、後牆與天花板
          const gb = Math.min(base, y1), H = Math.min(3.0, gb - 0.25), ux = (bx - ax) / len, uz = (bz - az) / len
          const shopFace = hasShop && isFront, ac = col(AWNING[awn]), inner = tint.clone().lerp(col('ffffff'), 0.35).multiplyScalar(0.8)
          const piece = (s0, s1, ya, yc) => {
            if (s1 - s0 < 0.05 || yc - ya < 0.02) return
            const x0 = ax + ux * s0, z0 = az + uz * s0, x1 = ax + ux * s1, z1 = az + uz * s1
            if (shopFace && ya < 0) { for (let s = s0; s < s1 - 0.05; s += 4) { const t = Math.min(s1, s + 4), u = ((Math.round(uShop * 4) + Math.floor(s / 4)) % 4) / 4; gs.seg(ax + ux * s, az + uz * s, ax + ux * t, az + uz * t, ya, yc, ac, nx, nz, flip, u + 0.003, u + 0.003 + 0.244 * (t - s) / 4, ya / 3.3, yc / 3.3) } }
            else gw.seg(x0, z0, x1, z1, ya, yc, tint, nx, nz, flip, 7 / 8 + 0.002, 1 - 0.002, ya / 13.2 + vOff, yc / 13.2 + vOff)
          }
          let cur = 0
          for (const p of ops) {
            piece(cur, p.a, y0, gb); cur = p.b
            const x0 = ax + ux * p.a, z0 = az + uz * p.a, x1 = ax + ux * p.b, z1 = az + uz * p.b, ix = -nx * p.d, iz = -nz * p.d
            gw.seg(x0, z0, x1, z1, y0, FLOOR_Y, tint, nx, nz, flip, 7 / 8 + 0.002, 1 - 0.002, y0 / 13.2 + vOff, FLOOR_Y / 13.2 + vOff)
            gw.seg(x0, z0, x1, z1, H, gb, tint, nx, nz, flip, 7 / 8 + 0.002, 1 - 0.002, vOff, vOff + 0.01)
            gp.face([[x0, FLOOR_Y, z0], [x1, FLOOR_Y, z1], [x1 + ix, FLOOR_Y, z1 + iz], [x0 + ix, FLOOR_Y, z0 + iz]], [0, 1, 0], floorC)
            gp.face([[x0, H, z0], [x1, H, z1], [x1 + ix, H, z1 + iz], [x0 + ix, H, z0 + iz]], [0, 1, 0], ceilC)
            gp.face([[x0, FLOOR_Y, z0], [x0 + ix, FLOOR_Y, z0 + iz], [x0 + ix, H, z0 + iz], [x0, H, z0]], [ux, 0, uz], inner)
            gp.face([[x1, FLOOR_Y, z1], [x1 + ix, FLOOR_Y, z1 + iz], [x1 + ix, H, z1 + iz], [x1, H, z1]], [-ux, 0, -uz], inner)
            gp.face([[x0 + ix, FLOOR_Y, z0 + iz], [x1 + ix, FLOOR_Y, z1 + iz], [x1 + ix, H, z1 + iz], [x0 + ix, H, z0 + iz]], [nx, 0, nz], inner.clone().multiplyScalar(0.9))
            Object.assign(p, { h: H, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, nx, nz, awn: shopFace })
          }
          piece(cur, len, y0, gb)
          if (shopFace) gp.ledge(ax, az, bx, bz, nx, nz, 1.0, 3.96, 4.12, ac.clone().multiplyScalar(0.9))
          yb = gb
          if (y1 - yb < 0.05) continue
        } else if (own && hasShop && isFront) {
          // 一樓店面只開在臨路的那一面，雨遮向外挑出
          for (let j = 0; j < n; j++) {
            const t0 = j / n, t1 = (j + 1) / n, x0 = ax + (bx - ax) * t0, z0 = az + (bz - az) * t0, x1 = ax + (bx - ax) * t1, z1 = az + (bz - az) * t1
            const ac = col(AWNING[kind === 'row' ? (awn + e * 3 + j * 5) % AWNING.length : awn]), u = ((Math.round(uShop * 4) + j) % 4) / 4
            gs.seg(x0, z0, x1, z1, -1.2, base, ac, nx, nz, flip, u + 0.003, u + 0.247, -1.2 / 3.3, 1)
            gp.ledge(x0, z0, x1, z1, nx, nz, 1.0, 3.96, 4.12, ac.clone().multiplyScalar(0.9))
          }
          yb = base
        }
        for (let j = 0; j < n; j++) {
          const t0 = j / n, t1 = (j + 1) / n, lr = lcg(i * 131 + e * 17 + j * 7 + 3)
          let wk = 7, c = tint
          if (len < 2.2) wk = 7
          else if (!own) wk = lr() < 0.5 ? 6 : 7
          else if (st === 5) wk = j % 3 === 1 ? 6 : 7
          else if (isFront || allSides) {
            wk = b.win
            if (kind === 'row' && isFront) { wk = [0, 1, 2, 3, 4][Math.floor(lr() * 5)]; c = tint.clone().lerp(col(LOT[Math.floor(lr() * LOT.length)]), 0.5) }   // 連棟：每一戶自己的顏色與窗
          } else wk = lr() < 0.18 ? 6 : 7                                                   // 透天的側牆、後牆多半是整面素牆
          gw.seg(ax + (bx - ax) * t0, az + (bz - az) * t0, ax + (bx - ax) * t1, az + (bz - az) * t1, yb, y1, c, nx, nz, flip, wk / 8 + 0.002, (wk + 1) / 8 - 0.002, yb / 13.2 + vOff, y1 / 13.2 + vOff)
        }
        // 陽台：公寓每層都有，透天與學校只在主要門面
        if (own && e === mainFront && len > 3.5 && (kind === 'apt' || kind === 'school' || ((kind === 'shop' || kind === 'row') && b.win === 2))) {
          const ux = (bx - ax) / len, uz = (bz - az) / len, rail = kind === 'school' ? tint.clone().multiplyScalar(1.05) : tint.clone().multiplyScalar(0.8)
          for (let f = 1; f < Math.min(floors, 9); f++) gp.ledge(ax + ux * 0.3, az + uz * 0.3, bx - ux * 0.3, bz - uz * 0.3, nx, nz, 0.8, f * 3.3, f * 3.3 + 1.05, rail)
        }
      }
    }
    raise(o, -1.2, b.top, true)
    const roofC = col(b.roof)
    const pitched = o.length === 4 && (kind === 'factory' || kind === 'house' || kind === 'temple')
    if (pitched) gt.gable(o, b.top, kind === 'temple' ? 3.2 : kind === 'factory' ? Math.min(3, 1.2 + Math.sqrt(area) * 0.05) : 2.1, roofC)
    else if (kind === 'factory' || kind === 'temple') gTin.poly(o, b.top, roofC, 2)
    else {
      gRoof.poly(o, b.top, roofC, 8)
      gRoof.walls(o, b.top, b.top + 0.9, roofC.clone().multiplyScalar(1.08), 8, 8)   // 女兒牆
    }
    if (kind === 'tower' || (kind === 'office' && floors >= 6)) {
      // 大樓頂部退縮的屋突
      let cx = 0, cz = 0; for (const q of o) { cx += q[0]; cz += q[1] } cx /= o.length; cz /= o.length
      const top2 = o.map(q => [cx + (q[0] - cx) * 0.62, cz + (q[1] - cz) * 0.62])
      raise(top2, b.top, b.top + 5.2, false); gRoof.poly(top2, b.top + 5.2, roofC, 8)
    }
    const flatRoof = !pitched && kind !== 'factory' && kind !== 'temple'
    // 屋頂上的東西要落在輪廓內、離邊緣一段距離
    const spot = pad => {
      for (let t = 0; t < 10; t++) {
        const x = b.box[0] + r() * (b.box[2] - b.box[0]), z = b.box[1] + r() * (b.box[3] - b.box[1])
        if ([[0, 0], [pad, 0], [-pad, 0], [0, pad], [0, -pad]].every(([dx, dz]) => pip(o, x + dx, z + dz))) return [x, z]
      }
      return null
    }
    const ang = Math.atan2(o[1][1] - o[0][1], o[1][0] - o[0][0])
    if (b.shed) {
      // 鐵皮加蓋
      const c = col(b.shed), p = o.length === 4 ? null : spot(3.2)
      const inner = o.length === 4 ? (() => { const cx = (o[0][0] + o[2][0]) / 2, cz = (o[0][1] + o[2][1]) / 2; return o.map(q => [cx + (q[0] - cx) * 0.74, cz + (q[1] - cz) * 0.74]) })() : p && rect(p[0], p[1], 5.5, 4.2, ang)
      if (inner && flatRoof) { gTin.walls(inner, b.top, b.top + 2.6, c, 2, 2); gTin.poly(inner, b.top + 2.6, c.clone().multiplyScalar(0.85), 2) }
    }
    if (flatRoof && kind !== 'house' && area > 130 && r() < 0.6) {
      // 樓梯間
      const p = spot(2.4)
      if (p) { const q = rect(p[0], p[1], 3.2, 3.2, ang); raise(q, b.top, b.top + 2.7, false); gRoof.poly(q, b.top + 2.7, roofC, 8) }
    }
    const tanks = !flatRoof || kind === 'office' ? 0 : area > 700 ? 3 : area > 160 ? 1 + (r() < 0.35 ? 1 : 0) : r() < 0.55 ? 1 : 0
    for (let k = 0; k < tanks; k++) {
      // 不鏽鋼水塔
      const p = spot(1.3)
      if (!p) continue
      gProp.walls(rect(p[0], p[1], 1.5, 1.5, ang), b.top, b.top + 0.55, col('6f747c'), 1, 1)
      const body = ngon(p[0], p[1], 0.68, 10)
      gProp.walls(body, b.top + 0.55, b.top + 2.05, col('cfd6dc'), 1, 1); gProp.poly(body, b.top + 2.05, col('e9eef2'))
      gProp.walls(ngon(p[0], p[1], 0.7, 10), b.top + 1.25, b.top + 1.35, col('9aa2aa'), 1, 1)
    }
  })
  // ---------- 國道：高架橋面與路堤 ----------
  W.viaduct.forEach((v, i) => {
    const o = v.outline, cx = (o[0][0] + o[2][0]) / 2, cz = (o[0][1] + o[2][1]) / 2
    if (v.kind === 'bank') gProp.walls(o, 0, v.top, col('a9a69c'), 1, 1)
    else {
      gProp.walls(o, v.top - 0.9, v.top, col('b4b1a8'), 1, 1); gProp.poly(o, v.top - 0.9, col('8f8c84'))
      if (i % 2 === 0) gProp.walls(ngon(cx, cz, 0.9, 8), 0, v.top - 0.9, col('b9b6ad'), 1, 1)
    }
    gProp.poly(o, v.top, col('55575e'))
    gProp.walls([o[0], o[1]], v.top, v.top + 0.9, col('c9c6bd'), 1, 1); gProp.walls([o[2], o[3]], v.top, v.top + 0.9, col('c9c6bd'), 1, 1)
  })
  // ---------- 街道設施 ----------
  const postLabels = []
  const post = (text, x, z, y, style) => { const s = label(text, style || { bg: '#eef3fff2', line: '#1f6fb2', fg: '#17324d' }); s.position.set(x, y, z); s.visible = false; scene.add(s); postLabels.push(s) }
  const gSig = [new TiledGeo(), new TiledGeo(), new TiledGeo()]
  for (const p of W.props) {
    const dx = Math.sin(p.a), dz = Math.cos(p.a)
    if (p.t === 'bus') {
      gProp.walls(ngon(p.x, p.z, 0.06, 6), 0, 2.7, col('8a8f98'), 1, 1)
      const q = rect(p.x, p.z, 0.08, 0.7, -p.a + Math.PI / 2); gProp.walls(q, 2.0, 2.7, col('1f6fb2'), 1, 1); gProp.poly(q, 2.7, col('1f6fb2'))
      const t = rect(p.x, p.z, 0.08, 0.5, -p.a + Math.PI / 2); gProp.walls(t, 1.2, 1.9, col('f4f4ee'), 1, 1)
      post('🚏 ' + (p.name || '公車站'), p.x, p.z, 2.9)
    } else if (p.t === 'signal') {
      gProp.walls(ngon(p.x, p.z, 0.11, 6), 0, 5.6, col('3f444c'), 1, 1)
      const ex = p.x + dx * 3.2, ez = p.z + dz * 3.2
      gProp.walls(rect((p.x + ex) / 2, (p.z + ez) / 2, 0.12, 3.2, -p.a), 5.4, 5.52, col('3f444c'), 1, 1)
      const house = rect(ex, ez, 1.5, 0.3, -p.a); gProp.walls(house, 4.9, 5.4, col('22252b'), 1, 1); gProp.poly(house, 5.4, col('22252b')); gProp.poly(house, 4.9, col('22252b'))
      // 三顆燈朝向來車兩側都看得到
      ;[-0.48, 0, 0.48].forEach((off, k) => { const lx = ex + Math.cos(p.a) * off, lz = ez - Math.sin(p.a) * off; gSig[k].walls(rect(lx, lz, 0.34, 0.36, -p.a), 4.98, 5.32, col('ffffff'), 1, 1) })
    } else if (p.t === 'hydrant') {
      gProp.walls(ngon(p.x, p.z, 0.16, 8), 0, 0.6, col('d9382f'), 1, 1); gProp.poly(ngon(p.x, p.z, 0.16, 8), 0.6, col('e85a4a'))
      gProp.walls(ngon(p.x, p.z, 0.1, 6), 0.6, 0.78, col('c0392b'), 1, 1); gProp.walls(rect(p.x, p.z, 0.5, 0.12, 0), 0.34, 0.48, col('c0392b'), 1, 1)
    } else if (p.t === 'art') {
      gProp.walls(rect(p.x, p.z, 1.4, 1.4, 0), 0, 0.5, col('b9b6ad'), 1, 1); gProp.poly(rect(p.x, p.z, 1.4, 1.4, 0), 0.5, col('c9c6bd'))
      for (let k = 0; k < 4; k++) { const q = rect(p.x, p.z, 0.9 - k * 0.14, 0.9 - k * 0.14, k * 0.5); gProp.walls(q, 0.5 + k * 0.6, 1.1 + k * 0.6, col(['c9a03a', 'd9b24a', 'b88a2a', 'e8c84a'][k]), 1, 1); gProp.poly(q, 1.1 + k * 0.6, col('f0d870')) }
      post('🗿 ' + (p.name || '公共藝術'), p.x, p.z, 3.3, { bg: '#fff8e6f2', line: '#c9a03a', fg: '#4a3a10' })
    } else if (p.t === 'vending') {
      const q = rect(p.x, p.z, 1.0, 0.8, -p.a); gProp.walls(q, 0, 1.9, col('d9382f'), 1, 1); gProp.poly(q, 1.9, col('b02a22'))
      gProp.walls(rect(p.x + dx * 0.41, p.z + dz * 0.41, 0.8, 0.02, -p.a), 0.7, 1.7, col('f4f4ee'), 1, 1)
    } else {
      gProp.walls(ngon(p.x, p.z, 0.05, 6), 0, 2.2, col('8a8f98'), 1, 1)
      if (p.t === 'bike') for (let k = -2; k <= 2; k++) { const q = rect(p.x + Math.cos(p.a) * k * 0.7, p.z - Math.sin(p.a) * k * 0.7, 0.12, 1.5, -p.a); gProp.walls(q, 0.3, 0.9, col('f4c430'), 1, 1) }
      post({ bike: '🚲 ' + (p.name || '公共自行車'), toilet: '🚻 公共廁所', locker: '📦 ' + (p.name || '智慧取物櫃') }[p.t], p.x, p.z, 2.4)
    }
  }
  // 上公園圓環：磚紅鋪面、樹籬、噴水池、紅色鐘塔（依實景照片）
  for (const f of W.features) if (f.t === 'fountain') {
    for (let k = 0; k < 18; k++) { const a = k / 18 * Math.PI * 2, hx = f.x + Math.cos(a) * 6.2, hz = f.z + Math.sin(a) * 6.2, hedge = ngon(hx, hz, 1.15, 7); gProp.walls(hedge, 0, 0.95, col('3f8038'), 1, 1); gProp.poly(hedge, 0.95, col('58a348')) }
    const basin = ngon(f.x, f.z, 3.4, 16), water = ngon(f.x, f.z, 3.0, 16)
    gProp.walls(basin, 0, 0.7, col('cfcac0'), 1, 1); gProp.poly(basin, 0.7, col('e2ded4')); gProp.poly(water, 0.72, col('6fb8dc'))
    gProp.walls(ngon(f.x, f.z, 0.5, 8), 0.7, 2.0, col('cfcac0'), 1, 1); gProp.poly(ngon(f.x, f.z, 1.1, 10), 2.0, col('e2ded4')); gProp.walls(ngon(f.x, f.z, 1.1, 10), 1.85, 2.0, col('cfcac0'), 1, 1)
    const tx = f.x - 10.5, tz = f.z + 3
    for (const s of [-1, 1]) { const q = rect(tx + s * 1.3, tz, 0.55, 0.55, 0); gProp.walls(q, 0, 6.4, col('b5343a'), 1, 1) }
    gProp.walls(rect(tx, tz, 3.2, 0.55, 0), 6.4, 7.0, col('b5343a'), 1, 1); gProp.poly(rect(tx, tz, 3.2, 0.55, 0), 7.0, col('c9484e'))
    gProp.walls(rect(tx, tz, 2.0, 0.7, 0), 2.6, 3.5, col('22252b'), 1, 1); gProp.poly(rect(tx, tz, 2.0, 0.7, 0), 3.5, col('22252b')); gProp.poly(rect(tx, tz, 2.0, 0.7, 0), 2.6, col('22252b'))
    gProp.walls(ngon(tx, tz, 0.75, 12), 4.6, 6.1, col('f4f1ea'), 1, 1); gProp.poly(ngon(tx, tz, 0.75, 12), 6.1, col('ffffff'))
    post('⛲ 上公園圓環', f.x, f.z, 3.2, { bg: '#fff8e6f2', line: '#b5343a', fg: '#4a1418' })
  }

  // 路燈桿
  const gBulb = new TiledGeo(), lampSpots = []
  for (const [x, z, a] of W.lamps) {
    gProp.walls(ngon(x, z, 0.1, 6), 0, 5.3, col('4a4f58'), 1, 1)
    const bx = x + Math.sin(a) * 0.9, bz = z + Math.cos(a) * 0.9
    gProp.walls(rect((x + bx) / 2, (z + bz) / 2, 0.12, 1.0, -a), 5.2, 5.32, col('4a4f58'), 1, 1)
    const head = rect(bx, bz, 0.34, 0.6, -a)
    gBulb.walls(head, 5.02, 5.2, col('ffffff'), 1, 1); gBulb.poly(head, 5.02, col('ffffff'))
    lampSpots.push([bx, bz])
  }
  for (const [g, m] of [...gWalls.map((g, k) => [g, wallMats[k]]), [gShop, shopMat], [gRoof, roofMat], [gTin, tinMat], [gProp, propMat], [gSide, propMat], [gBank, propMat]]) {
    for (const mesh of g.meshes(m)) { mesh.castShadow = mesh.receiveShadow = true; scene.add(mesh) }
  }
  const bulbMat = new T.MeshBasicMaterial({ color: 0x8a8f98, side: T.DoubleSide })
  for (const m of gBulb.meshes(bulbMat)) scene.add(m)
  // 路燈在地上的光暈（入夜才亮）
  const poolTex = new T.CanvasTexture(canvas(64, 64, c => { const g = c.createRadialGradient(32, 32, 1, 32, 32, 31); g.addColorStop(0, '#ffd9a0'); g.addColorStop(0.4, '#c9853a66'); g.addColorStop(1, '#00000000'); c.fillStyle = g; c.fillRect(0, 0, 64, 64) }))
  const poolMat = new T.MeshBasicMaterial({ map: poolTex, transparent: true, depthWrite: false, blending: T.AdditiveBlending, opacity: 0, fog: false })
  const pools = new T.InstancedMesh(new T.PlaneGeometry(15, 15).rotateX(-Math.PI / 2), poolMat, lampSpots.length)
  const mtx = new T.Matrix4()
  lampSpots.forEach(([x, z], i) => pools.setMatrixAt(i, mtx.makeTranslation(x, 0.09, z)))
  pools.renderOrder = 8; pools.frustumCulled = false; scene.add(pools)
  // 紅綠燈燈號（每 24 秒一輪）
  const sigMats = ['ff3b30', 'ffcc00', '34d058'].map(() => new T.MeshBasicMaterial({ side: T.DoubleSide }))
  gSig.forEach((g, k) => { for (const m of g.meshes(sigMats[k])) scene.add(m) })
  function tickSignals(now) {
    const t = (now / 1000) % 24, on = t < 11 ? 2 : t < 13 ? 1 : 0
    ;[0xff3b30, 0xffcc00, 0x34d058].forEach((c, k) => sigMats[k].color.set(k === on ? c : 0x2a2d33))
  }
  // 路邊機車與停車場汽車：各用一個 InstancedMesh，顏色逐台不同
  const PAINT = ['f4f4f0', 'd9534f', '3b7dd8', '2a2d33', 'f0c030', '8a8f98', '39a36b', 'e8e0d0']
  function fleet(geo, list) {
    const model = geo.mesh(new T.MeshLambertMaterial()).geometry, mat = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })
    const q = new T.Quaternion(), up = new T.Vector3(0, 1, 0), p = new T.Vector3(), one = new T.Vector3(1, 1, 1), tiles = new Map()
    for (const it of list) { const k = Math.floor(it[0] / 320) * 4099 + Math.floor(it[1] / 320); if (!tiles.has(k)) tiles.set(k, []); tiles.get(k).push(it) }
    for (const part of tiles.values()) {
      const mesh = new T.InstancedMesh(model, mat, part.length)
      part.forEach(([x, z, a, ci], i) => { mesh.setMatrixAt(i, mtx.compose(p.set(x, 0, z), q.setFromAxisAngle(up, a), one)); mesh.setColorAt(i, col(PAINT[ci % PAINT.length])) })
      mesh.computeBoundingSphere(); mesh.castShadow = mesh.receiveShadow = true; scene.add(mesh)
    }
  }
  const box = (g, cx, cz, w, d, y0, y1, c) => { const q = rect(cx, cz, w, d, 0); g.walls(q, y0, y1, c, 1, 1); g.poly(q, y1, c); return g }
  const gScooter = new Geo(), WH = col('ffffff'), DK = col('30323a'), TY = col('1c1d22')
  box(gScooter, 0, 0.55, 0.12, 0.42, 0, 0.42, TY); box(gScooter, 0, -0.55, 0.14, 0.44, 0, 0.44, TY)
  box(gScooter, 0, 0.05, 0.3, 0.8, 0.26, 0.38, WH); box(gScooter, 0, 0.5, 0.36, 0.12, 0.3, 0.98, WH); box(gScooter, 0, -0.32, 0.34, 0.66, 0.38, 0.66, WH)
  box(gScooter, 0, -0.28, 0.3, 0.6, 0.66, 0.78, DK); box(gScooter, 0, 0.46, 0.6, 0.07, 0.98, 1.05, DK); box(gScooter, 0, 0.58, 0.16, 0.05, 0.72, 0.86, col('ffe9a0'))
  fleet(gScooter, W.scooters)
  const gCar = new Geo()
  for (const [sx, sz] of [[0.82, 1.35], [-0.82, 1.35], [0.82, -1.3], [-0.82, -1.3]]) box(gCar, sx, sz, 0.24, 0.66, 0, 0.66, TY)
  box(gCar, 0, 0, 1.78, 4.3, 0.3, 0.98, WH); box(gCar, 0, -0.2, 1.62, 2.3, 0.98, 1.5, col('3a4654')); box(gCar, 0, -0.2, 1.66, 2.0, 1.5, 1.56, WH)
  box(gCar, 0.6, 2.13, 0.36, 0.06, 0.62, 0.8, col('fff2c0')); box(gCar, -0.6, 2.13, 0.36, 0.06, 0.62, 0.8, col('fff2c0')); box(gCar, 0.6, -2.13, 0.36, 0.06, 0.66, 0.82, col('c0392b')); box(gCar, -0.6, -2.13, 0.36, 0.06, 0.66, 0.82, col('c0392b'))
  fleet(gCar, W.cars)
  // 路面上的路名
  const decalMats = [], decalByName = new Map()
  for (const r of W.roads) {
    if (!r.name || !['main', 'street', 'lane'].includes(r.kind)) continue
    let since = 60
    for (let i = 1; i < r.pts.length; i++) {
      const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i], len = Math.hypot(bx - ax, bz - az)
      since += len
      const size = Math.min(2.2, r.width * 0.3), w = size * (r.name.length + 0.6)
      if (since < 110 || len < w + 2) continue
      since = 0
      let mat = decalByName.get(r.name)
      if (!mat) {
        const cw = 64 * Math.ceil(r.name.length + 1)
        const c = canvas(cw, 80, ctx => { ctx.font = '900 60px "PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif'; ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(r.name, cw / 2, 44) })
        const tex = new T.CanvasTexture(c); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 4
        mat = new T.MeshLambertMaterial({ map: tex, transparent: true, opacity: 0.78, depthWrite: false })
        decalByName.set(r.name, mat); decalMats.push(mat)
      }
      const m = new T.Mesh(new T.PlaneGeometry(w, size * 1.25).rotateX(-Math.PI / 2), mat)
      let ux = (bx - ax) / len, uz = (bz - az) / len
      if (ux < 0) { ux = -ux; uz = -uz }
      m.position.set((ax + bx) / 2, 0.06, (az + bz) / 2); m.rotation.y = Math.atan2(-uz, ux); m.renderOrder = 7; m.receiveShadow = true
      scene.add(m)
    }
  }


  // ---------- 看板精靈：角色、樹、標籤 ----------
  const tinted = []
  let spriteTint = new T.Color(0xffffff)
  function billboard(canvasEl, w, h, opts = {}) {
    const tex = pixelTex(canvasEl, false)
    const mat = new T.SpriteMaterial({ map: tex, alphaTest: 0.5, transparent: false, fog: true, ...opts })
    const s = new T.Sprite(mat)
    s.center.set(0.5, 0); s.scale.set(w, h, 1)
    return s
  }
  const treeKinds = Art.trees().map(t => ({ ...t, tex: pixelTex(t.canvas, false) }))
  const treeMats = treeKinds.map(t => new T.SpriteMaterial({ map: t.tex, alphaTest: 0.5, fog: true }))
  tinted.push(...treeMats)
  const treeTiles = new Map()
  const treeList = W.trees.map(([x, z, , sc], i) => {
    const k = (Math.imul(i + 7, 2654435761) >>> 0) % treeKinds.length, t = treeKinds[k]
    const s = new T.Sprite(treeMats[k])
    s.center.set(0.5, 0); s.scale.set(t.w * sc, t.h * sc, 1); s.position.set(x, 0, z)
    const tk = Math.floor(x / 200) * 4099 + Math.floor(z / 200)
    if (!treeTiles.has(tk)) { const g = new T.Group(); g.userData.c = [Math.floor(x / 200) * 200 + 100, Math.floor(z / 200) * 200 + 100]; scene.add(g); treeTiles.set(tk, g) }
    treeTiles.get(tk).add(s)
    return { x, z, shade: t.shade * sc }
  })
  // 樹影：貼地的橢圓，方向與長度跟著太陽走
  const shadowTex = new T.CanvasTexture(canvas(32, 32, c => { const g = c.createRadialGradient(16, 16, 2, 16, 16, 15); g.addColorStop(0, '#000a'); g.addColorStop(1, '#0000'); c.fillStyle = g; c.fillRect(0, 0, 32, 32) }))
  const treeShadeMat = new T.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.5 })
  const treeShade = new T.InstancedMesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), treeShadeMat, treeList.length)
  treeShade.renderOrder = 7; treeShade.frustumCulled = false; scene.add(treeShade)
  function layTreeShadows(dx, dz, stretch) {
    const q = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), Math.atan2(-dz, dx)), p = new T.Vector3(), s = new T.Vector3()
    treeList.forEach((t, i) => {
      const len = t.shade * 2 * (1 + stretch)
      p.set(t.x + dx * len * 0.32, 0.08, t.z + dz * len * 0.32); s.set(len, 1, t.shade * 2)
      treeShade.setMatrixAt(i, mtx.compose(p, q, s))
    })
    treeShade.instanceMatrix.needsUpdate = true
  }
  function label(text, style) {
    const font = 'bold 26px "PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif'
    const probe = document.createElement('canvas').getContext('2d'); probe.font = font
    const w = Math.ceil(probe.measureText(text).width) + 28, h = 44
    const c = canvas(w, h, ctx => {
      ctx.fillStyle = style.bg; ctx.strokeStyle = style.line; ctx.lineWidth = 3
      ctx.beginPath(); ctx.roundRect(2, 2, w - 4, h - 4, 8); ctx.fill(); ctx.stroke()
      ctx.font = font; ctx.fillStyle = style.fg; ctx.textBaseline = 'middle'; ctx.fillText(text, 14, h / 2 + 2)
    })
    const tex = new T.CanvasTexture(c); tex.colorSpace = T.SRGBColorSpace
    const s = new T.Sprite(new T.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false, fog: false }))
    s.renderOrder = 30; s.center.set(0.5, 0); s.userData.aspect = w / h; s.scale.set(w / h, 1, 1)
    return s
  }
  const landmarks = []
  for (const b of W.buildings) if (b.name) {
    const s = label(b.name, { bg: '#171b33d9', line: '#f4e9c9', fg: '#f7f3e8' })
    const cx = b.outline.reduce((t, p) => t + p[0], 0) / b.outline.length, cz = b.outline.reduce((t, p) => t + p[1], 0) / b.outline.length
    s.position.set(cx, b.top + 3, cz); s.scale.set(s.userData.aspect * 2.6, 2.6, 1); scene.add(s); landmarks.push(s)
  }
  // ---------- 店面與招牌：每家店依行業與品牌有自己的門面、橫招牌與直式招牌，走近才建立、走遠就釋放 ----------
  const FRONT = {
    convenience: 'conv', restaurant: 'eat', fast_food: 'eat', streetfood: 'stall', beverages: 'drink', cafe: 'drink', bakery: 'bakery', clothes: 'clothes',
    optician: 'optic', electronics: 'tech', chemist: 'drug', pharmacy: 'drug', clinic: 'clinic', dentist: 'clinic', hospital: 'clinic', bank: 'bank', post_office: 'bank',
    beauty: 'beauty', auto: 'garage', fuel: 'garage', car: 'garage', supermarket: 'market', marketplace: 'market', place_of_worship: 'temple',
    hotel: 'neon', entertainment: 'neon', karaoke_box: 'neon', realestate: 'estate',
    books: 'retail', gift: 'retail', sports: 'retail', pet: 'retail', variety_store: 'retail', doityourself: 'retail', lottery: 'retail', laundry: 'retail',
  }
  // 連鎖品牌用大家認得的配色（只取顏色，不畫商標）：[比對, 招牌底色, 字色, 三條橫條]
  const BRAND = [
    [/7.?eleven|統一超商/i, '#ffffff', '#1a7a3c', ['#f58220', '#1a7a3c', '#e2231a']], [/全家|familymart/i, '#ffffff', '#0090d9', ['#00a651', '#ffffff', '#00a0e9']],
    [/萊爾富/, '#ffffff', '#e60012', ['#e60012', '#ffffff', '#e60012']], [/ok超商/i, '#e60012', '#ffffff', ['#e60012', '#ffffff', '#e60012']],
    [/全聯/, '#0b4ea2', '#ffffff', ['#0b4ea2', '#ffffff', '#e2231a']], [/家樂福/, '#ffffff', '#1e5aa8', ['#1e5aa8', '#ffffff', '#e2231a']],
    [/屈臣氏/, '#00a0a0', '#ffffff'], [/康是美/, '#f08300', '#ffffff'], [/寶雅/, '#e5007f', '#ffffff'], [/85度|85°/, '#1a1a1a', '#e2231a'], [/摩斯/, '#ffffff', '#d6001c'],
    [/肯德基/, '#e4002b', '#ffffff'], [/麥當勞/, '#da291c', '#ffc72c'], [/清心/, '#3b8f3b', '#ffffff'], [/coco/i, '#f39800', '#ffffff'], [/茶湯會/, '#7a1f1f', '#f4e0b0'],
    [/50嵐/, '#ffe100', '#0b4ea2'], [/星巴克/, '#00704a', '#ffffff'], [/路易莎/, '#1a1a1a', '#c9a03a'], [/全國電子/, '#e60012', '#ffffff'], [/燦坤/, '#ffd400', '#e60012'],
    [/順發/, '#0b4ea2', '#ffffff'], [/小北/, '#ffd400', '#e60012'], [/中華電信/, '#0b4ea2', '#ffffff'], [/台灣大哥大/, '#f36f21', '#ffffff'], [/遠傳/, '#e60012', '#ffffff'],
    [/亞太/, '#00a0a0', '#ffffff'], [/郵局/, '#00843d', '#ffffff'], [/八方雲集/, '#f39800', '#7a1f1f'],
  ]
  // 各行業常見的招牌配色，從中依店家固定挑一組
  const PALETTE = {
    eat: [['#c0392b', '#fff4d6'], ['#f4c430', '#a01f1f'], ['#7a1f1f', '#f4e0b0'], ['#f7f3e6', '#c0392b'], ['#e67e22', '#ffffff'], ['#2f6b3a', '#fff4d6']],
    stall: [['#f4c430', '#c0392b'], ['#c0392b', '#ffe08a'], ['#ffffff', '#c0392b']], drink: [['#2f9aa8', '#ffffff'], ['#f39800', '#ffffff'], ['#3b8f3b', '#ffffff'], ['#f7f3e6', '#7a4b2a'], ['#e86a9a', '#ffffff']],
    bakery: [['#7a4b2a', '#f4e0b0'], ['#f3e4c8', '#7a4b2a']], clothes: [['#1a1a1a', '#ffffff'], ['#e86a9a', '#ffffff'], ['#f7f3e6', '#1a1a1a'], ['#8a5bc4', '#ffffff']],
    optic: [['#1f6fb2', '#ffffff'], ['#f7f3e6', '#1f6fb2']], tech: [['#0b4ea2', '#ffffff'], ['#e60012', '#ffffff'], ['#1a1a1a', '#6ad0ff']], drug: [['#1e8f5a', '#ffffff'], ['#ffffff', '#1e8f5a']],
    clinic: [['#ffffff', '#1e8f5a'], ['#ffffff', '#1f6fb2'], ['#dff0e6', '#17603c']], bank: [['#1f3a6b', '#f4e9c9'], ['#7a1f1f', '#f4e0b0'], ['#17603c', '#ffffff'], ['#0b4ea2', '#ffffff']],
    beauty: [['#1a1a1a', '#e8b4d0'], ['#c2456f', '#ffffff'], ['#7a4bb0', '#ffffff'], ['#f7e6ee', '#c2456f']], garage: [['#0b4ea2', '#ffd400'], ['#ffd400', '#1a1a1a'], ['#e60012', '#ffffff']],
    market: [['#1e8f5a', '#ffffff'], ['#c0392b', '#ffe08a']], temple: [['#7a1f1f', '#e8c84a']], neon: [['#1a1630', '#ff6ad0'], ['#1a1630', '#6ad0ff'], ['#2a1040', '#ffd98a']],
    estate: [['#c0392b', '#ffffff'], ['#f4c430', '#1a1a1a'], ['#1e8f5a', '#ffffff']], retail: [['#d98a1f', '#ffffff'], ['#1f6fb2', '#ffffff'], ['#f7f3e6', '#c0392b'], ['#c2456f', '#ffffff'], ['#17808f', '#ffffff']],
    office: [['#2b3350', '#f4e9c9'], ['#f7f3e6', '#2b3350'], ['#4b5563', '#ffffff']],
  }
  const FONT = '"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif'
  const shopsAlive = new Set()
  let signGlow = 0
  function makeShop(n) {
    const seedNum = [...n.id].reduce((t, ch) => (t * 31 + ch.charCodeAt(0)) >>> 0, 7), r = lcg(seedNum)
    const kind = FRONT[n.cat] || 'office', brand = BRAND.find(b => b[0].test(n.name))
    // n.seen：從街景照片看到的實際招牌配色與形式，優先於品牌表與行業預設
    const seen = n.seen
    const [bg, fg] = seen ? [seen.bg, seen.fg] : brand ? [brand[1], brand[2]] : (pal => pal[Math.floor(r() * pal.length)])(PALETTE[kind] || PALETTE.retail)
    const main = bg === '#ffffff' || bg === '#f7f3e6' ? fg : bg
    const C = { main, accent: fg === '#ffffff' ? '#ffd98a' : fg, light: ['#ece8df', '#e6e2d6', '#efe6dc'][Math.floor(r() * 3)], s1: brand?.[3]?.[0] || main, s2: brand?.[3]?.[1] || '#ffffff', s3: brand?.[3]?.[2] || main }
    // 橫招牌掛在店口上方；店面的陳設畫在店口裡面的後牆上，前面擺一座櫃台
    const op = n.open, w = op.b - op.a, sf = n.face
    const c = canvas(256, 72, ctx => {
      ctx.fillStyle = bg; ctx.fillRect(0, 0, 256, 72)
      ctx.strokeStyle = fg; ctx.globalAlpha = 0.85; ctx.lineWidth = 4; ctx.strokeRect(4, 4, 248, 64); ctx.globalAlpha = 1
      ctx.fillStyle = '#00000030'; ctx.fillRect(0, 68, 256, 4)
      const text = n.icon + ' ' + n.name
      let size = 36
      do { ctx.font = `900 ${size}px ${FONT}`; size -= 2 } while (ctx.measureText(text).width > 230 && size > 12)
      ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, 128, 37)
    })
    const tex = new T.CanvasTexture(c); tex.colorSpace = T.SRGBColorSpace; tex.magFilter = T.NearestFilter; tex.anisotropy = 4
    const mat = lit({ vertexColors: false, map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: signGlow })
    const group = new T.Group(), plane = new T.Mesh(new T.PlaneGeometry(w + 0.3, 0.95), mat)
    // 有雨遮的店面，招牌立在雨遮前緣（從上方看才不會被雨遮蓋住）
    const so = op.awn ? 1.04 : 0.1, sy = op.awn ? 4.08 : op.h + 0.475
    plane.position.set(op.cx + op.nx * so, sy, op.cz + op.nz * so); plane.rotation.y = sf; plane.material.side = T.DoubleSide
    const bc = canvas(256, 224, ctx => { ctx.imageSmoothingEnabled = false; ctx.drawImage(Art.front(kind, C, seedNum), 0, 0, 256, 224) })
    const bt = new T.CanvasTexture(bc); bt.colorSpace = T.SRGBColorSpace; bt.magFilter = T.NearestFilter
    const bm = lit({ vertexColors: false, map: bt, emissive: 0xffffff, emissiveMap: bt, emissiveIntensity: 0.35 })
    const back = new T.Mesh(new T.PlaneGeometry(w, op.h - FLOOR_Y), bm)
    back.position.set(op.cx - op.nx * (op.d - 0.04), (op.h + FLOOR_Y) / 2, op.cz - op.nz * (op.d - 0.04)); back.rotation.y = sf
    const cm = lit({ vertexColors: false, color: main }), desk = new T.Mesh(new T.BoxGeometry(w * 0.6, 0.95, 0.42), cm)
    const side = (r() < 0.5 ? 1 : -1) * w * 0.12
    desk.position.set(op.cx - op.nx * 0.5 + Math.cos(sf) * side, FLOOR_Y + 0.475, op.cz - op.nz * 0.5 - Math.sin(sf) * side); desk.rotation.y = sf; desk.castShadow = true
    group.add(plane, back, desk)
    const mats = [mat, bm, cm], texs = [tex, bt]
    const roll = r()
    if (seen ? seen.v && n.wallTop > 5 : n.wallTop > 7.2 && roll < 0.8) {
      const vbg = seen?.vbg || bg, vfg = seen?.vfg || fg
      // 直式招牌：垂直掛在牆外，字由上往下排
      const chars = [...n.name.replace(/\s/g, '')], latin = /^[\x00-\x7f]+$/.test(n.name)
      const vc = canvas(64, 232, ctx => {
        ctx.fillStyle = vbg; ctx.fillRect(0, 0, 64, 232); ctx.strokeStyle = vfg; ctx.lineWidth = 3; ctx.strokeRect(3, 3, 58, 226)
        ctx.fillStyle = vfg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
        if (latin) { ctx.translate(32, 116); ctx.rotate(Math.PI / 2); let size = 34; do { ctx.font = `900 ${size}px ${FONT}`; size -= 2 } while (ctx.measureText(n.name).width > 210 && size > 10); ctx.fillText(n.name, 0, 2) }
        else { const show = chars.slice(0, 7), step = Math.min(44, 216 / show.length); ctx.font = `900 ${Math.min(40, step - 2)}px ${FONT}`; show.forEach((ch, i) => ctx.fillText(ch, 32, 116 + (i - (show.length - 1) / 2) * step + 2)) }
      })
      const vt = new T.CanvasTexture(vc); vt.colorSpace = T.SRGBColorSpace; vt.anisotropy = 4
      const vm = lit({ vertexColors: false, map: vt, emissive: 0xffffff, emissiveMap: vt, emissiveIntensity: signGlow })
      const board = new T.Mesh(new T.BoxGeometry(0.16, 2.9, 0.8), vm), side = r() < 0.5 ? 1.55 : -1.55
      board.position.set(n.sign[0] + Math.cos(sf) * side + Math.sin(sf) * 0.5, Math.min(n.wallTop - 1.7, 5.9 + r() * 1.5), n.sign[1] - Math.sin(sf) * side + Math.cos(sf) * 0.5)
      board.rotation.y = sf; board.castShadow = true
      group.add(board); mats.push(vm); texs.push(vt)
    }
    scene.add(group)
    n.shop = { group, mats, texs }; shopsAlive.add(n)
  }
  function dropShop(n) {
    scene.remove(n.shop.group)
    for (const m of n.shop.mats) m.dispose(); for (const t of n.shop.texs) t.dispose()
    n.shop.group.traverse(o => o.geometry && o.geometry.dispose())
    n.shop = null; shopsAlive.delete(n)
  }

  // ---------- 角色 ----------
  const CHAR_H = 2.3, CHAR_W = CHAR_H * S.CW / S.CH
  function character(look) {
    const s = billboard(S.sheet(look), CHAR_W, CHAR_H)
    s.material.map.repeat.set(1 / 3, 1 / 4)
    s.material.color.copy(spriteTint); tinted.push(s.material)
    s.userData.setFrame = (dir, step) => s.material.map.offset.set(step / 3, 1 - (dir + 1) / 4)
    s.userData.setFrame(0, 0)
    return s
  }
  const blobGeo = new T.PlaneGeometry(1.5, 1.1).rotateX(-Math.PI / 2), blobMat = new T.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })
  function blob() { const m = new T.Mesh(blobGeo, blobMat); m.position.y = 0.07; m.renderOrder = 7; return m }
  const hero = { x: W.spots[0][1], z: W.spots[0][2], dir: 0, phase: 0, group: new T.Group(), sprite: null, ghost: null }
  scene.add(hero.group)
  function dressHero() {
    for (const old of [hero.sprite, hero.ghost]) if (old) { hero.group.remove(old); old.material.map.dispose(); old.material.dispose(); const i = tinted.indexOf(old.material); if (i >= 0) tinted.splice(i, 1) }
    hero.sprite = character(avatar)
    // 被建物擋住時顯示的剪影（深度測試反過來畫）
    hero.ghost = billboard(S.sheet(avatar, '#ffffff'), CHAR_W, CHAR_H, { alphaTest: 0.5, transparent: true, opacity: 0.62, color: 0x0b0f24, depthFunc: T.GreaterDepth, depthWrite: false, fog: false })
    hero.ghost.material.map.repeat.set(1 / 3, 1 / 4); hero.ghost.renderOrder = 20
    hero.group.add(hero.sprite, hero.ghost)
    if (hero.tag) { hero.group.remove(hero.tag); hero.tag.material.map.dispose(); hero.tag.material.dispose() }
    hero.tag = label('▼ ' + (avatar.name || '你'), { bg: '#ffcf5af2', line: '#171b33', fg: '#171b33' })
    hero.tag.position.y = CHAR_H + 0.3; hero.tag.renderOrder = 31
    hero.group.add(hero.tag)
  }
  hero.group.add(blob())

  const npcs = W.npcs.map(n => ({ ...n, sprite: null, tag: null, shop: null, group: null, faceNow: n.face }))
  function spawnNpc(n) {
    n.sprite = character(n.look); n.group = new T.Group()
    n.group.add(n.sprite, blob()); n.group.position.set(n.x, n.open ? FLOOR_Y : sideY(n.x, n.z), n.z); scene.add(n.group)
    if (n.cart) addCart(n)
  }
  // 攤販的餐車：車身、檯面、遮陽棚與寫著店名的布條；擺不進店裡的商家（cart = 2）用摺疊桌加大陽傘
  const cartMats = new Map(), cartMat = hex => cartMats.get(hex) || cartMats.set(hex, new T.MeshLambertMaterial({ color: '#' + hex })).get(hex)
  const CG = { body: new T.BoxGeometry(1.9, 0.85, 0.8), top: new T.BoxGeometry(2.05, 0.06, 0.95), post: new T.BoxGeometry(0.05, 1.1, 0.05), roof: new T.BoxGeometry(2.3, 0.1, 1.5), wheel: new T.CylinderGeometry(0.24, 0.24, 0.1, 10).rotateZ(Math.PI / 2), pot: new T.CylinderGeometry(0.2, 0.17, 0.22, 8), table: new T.BoxGeometry(1.8, 0.06, 0.8), leg: new T.BoxGeometry(0.05, 0.8, 0.05), pole: new T.CylinderGeometry(0.03, 0.03, 2.5, 6), umb: new T.ConeGeometry(1.5, 0.55, 8), flag: new T.PlaneGeometry(2.1, 0.44) }
  const CART_C = ['d9534f', 'e0a030', '3b7dd8', '39a36b', 'e86a9a', '2f9aa8', 'c0392b', 'f2b134']
  function addCart(n) {
    const seedNum = [...n.id].reduce((t, ch) => (t * 31 + ch.charCodeAt(0)) >>> 0, 7), r = lcg(seedNum), hue = CART_C[Math.floor(r() * CART_C.length)]
    const g = new T.Group(), put = (geo, hex, x, y, z) => { const m = new T.Mesh(geo, cartMat(hex)); m.position.set(x, y, z); m.castShadow = true; g.add(m); return m }
    if (n.cart === 1) {
      put(CG.body, hue, 0, 0.72, 0); put(CG.top, 'd9dcdf', 0, 1.18, 0)
      for (const [x, z] of [[-0.95, -0.4], [0.95, -0.4], [-0.95, 0.4], [0.95, 0.4]]) put(CG.post, '8a8f98', x, 1.76, z)
      put(CG.roof, r() < 0.5 ? hue : 'f4f1e8', 0, 2.34, 0.1)
      put(CG.wheel, '2b2b30', -1.0, 0.24, 0.15); put(CG.wheel, '2b2b30', 1.0, 0.24, 0.15)
      put(CG.pot, 'b9bdc4', -0.5, 1.32, -0.05); put(CG.pot, '8a8f98', 0.1, 1.32, 0.1)
    } else {
      put(CG.table, 'e9e4d8', 0, 0.85, 0)
      for (const [x, z] of [[-0.8, -0.3], [0.8, -0.3], [-0.8, 0.3], [0.8, 0.3]]) put(CG.leg, '8a8f98', x, 0.42, z)
      put(CG.pole, '8a8f98', 0.6, 1.25, -0.55); put(CG.umb, hue, 0.6, 2.6, -0.55)
      put(CG.pot, 'b9bdc4', -0.4, 0.99, 0)
    }
    const fc = canvas(256, 54, ctx => {
      ctx.fillStyle = n.cart === 1 ? '#fff8e6' : '#' + hue; ctx.fillRect(0, 0, 256, 54); ctx.strokeStyle = '#c0392b'; ctx.lineWidth = 4; ctx.strokeRect(2, 2, 252, 50)
      const text = n.icon + ' ' + n.name; let size = 34
      do { ctx.font = `900 ${size}px ${FONT}`; size -= 2 } while (ctx.measureText(text).width > 236 && size > 10)
      ctx.fillStyle = n.cart === 1 ? '#c0392b' : '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, 128, 29)
    })
    const ft = new T.CanvasTexture(fc); ft.colorSpace = T.SRGBColorSpace
    const fm = new T.MeshLambertMaterial({ map: ft, side: T.DoubleSide, emissive: 0xffffff, emissiveMap: ft, emissiveIntensity: 0.3 })
    const flag = new T.Mesh(CG.flag, fm); flag.position.set(0, n.cart === 1 ? 2.02 : 0.55, n.cart === 1 ? 0.86 : 0.41); g.add(flag)
    g.position.set(Math.sin(n.face) * 0.95, 0, Math.cos(n.face) * 0.95); g.rotation.y = n.face
    n.group.add(g); n.cartFlag = fm
  }
  function despawnNpc(n) {
    scene.remove(n.group)
    const i = tinted.indexOf(n.sprite.material); if (i >= 0) tinted.splice(i, 1)
    n.sprite.material.map.dispose(); n.sprite.material.dispose()
    if (n.tag) { n.tag.material.map.dispose(); n.tag.material.dispose() }
    if (n.cartFlag) { n.cartFlag.map.dispose(); n.cartFlag.dispose(); n.cartFlag = null }
    n.sprite = n.group = n.tag = null
  }
  // NPC 也擋路：用網格索引，免得每一步都掃過全部店員
  const npcCells = new Map()
  for (const n of npcs) { const k = Math.floor(n.x / 8) * 4099 + Math.floor(n.z / 8); if (!npcCells.has(k)) npcCells.set(k, []); npcCells.get(k).push(n) }
  const cartSpots = npcs.filter(n => n.cart).map(n => [n.x + Math.sin(n.face) * 0.95, n.z + Math.cos(n.face) * 0.95])
  npcBlocks = (x, z) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const cell = npcCells.get((Math.floor(x / 8) + i) * 4099 + Math.floor(z / 8) + j); if (cell) for (const n of cell) if (Math.hypot(n.x - x, n.z - z) < 0.75) return true }
    for (const c of cartSpots) if (Math.abs(c[0] - x) < 1.3 && Math.hypot(c[0] - x, c[1] - z) < 1.05) return true
    return false
  }
  function makeTag(n) {
    n.tag = label(n.icon + ' ' + n.name, n.sells ? { bg: '#fff8e6f2', line: '#e0452f', fg: '#2a2230' } : { bg: '#eef3fff2', line: '#3b6fd8', fg: '#2a2230' })
    n.tag.position.y = CHAR_H + 0.35; n.group.add(n.tag)
  }

  // ---------- 時間與光影 ----------
  // 一天的關鍵時刻，其餘時間在兩個時刻之間內插。概念延伸自 skill 的光照預設（中性日光、暖色斜陽、夜間暖窗）。
  //        時  天空      天光      地面反光  環境  主光色    主光  窗燈  角色色調  路燈
  const KEY = [
    [0, '141a36', '5564a8', '1d2034', 0.85, '8fa0e8', 0.5, 1.3, '8e9ad6', 1],
    [4.6, '161d3c', '5868ac', '1f2238', 0.85, '8fa0e8', 0.5, 1.1, '8e9ad6', 1],
    [5.4, '5a5584', '9a94c8', '3a3550', 0.85, 'b0a0d8', 0.3, 0.9, 'b4acd8', 0.9],
    [6.1, 'f0b9a0', 'ffd2c0', '8a7480', 0.95, 'ffb080', 1.5, 0.45, 'ffdccf', 0.3],
    [7.2, 'cfe6f0', 'f2f7ff', 'b9b0a0', 1.3, 'fff0d8', 2.1, 0, 'ffffff', 0],
    [12, 'bfe0ee', 'eef6ff', 'bdb4a4', 1.55, 'fffaf0', 2.5, 0, 'ffffff', 0],
    [15.5, 'c6e2ec', 'f0f5fb', 'b9b0a0', 1.45, 'ffecc8', 2.3, 0, 'fffaf2', 0],
    [17.2, 'f2c79a', 'ffd9b8', '86707c', 1.05, 'ff9c5c', 2.1, 0.3, 'ffd6bc', 0.2],
    [18.1, 'e58a6e', 'f0a890', '5a4a66', 0.95, 'ff7a52', 1.3, 0.8, 'f0b8ac', 0.8],
    [18.8, '6a5a94', 'a898d0', '353050', 0.88, 'c090c8', 0.35, 1.15, 'b8a8d8', 1],
    [19.8, '1a2040', '5c6cb0', '1f2238', 0.85, '8fa0e8', 0.5, 1.35, '8e9ad6', 1],
    [24, '141a36', '5564a8', '1d2034', 0.85, '8fa0e8', 0.5, 1.3, '8e9ad6', 1],
  ].map(k => ({ h: k[0], bg: col(k[1]), sky: col(k[2]), gnd: col(k[3]), hemi: k[4], sun: col(k[5]), power: k[6], glow: k[7], tint: col(k[8]), lamp: k[9] }))
  const savedTime = store.get('toufen.time', {})
  const clock = { mode: ['real', 'flow', 'fixed'].includes(savedTime.mode) ? savedTime.mode : 'real', hour: typeof savedTime.hour === 'number' ? savedTime.hour : 12, applied: -1 }
  // 還沒選過時間模式的訪客如果在晚上來，先給下午的光線（第一眼看得清楚），可以再切回現實時間
  let nightDefault = false
  if (!savedTime.mode) { const h = (Date.now() / 3600000 + 8) % 24; if (h < 6.5 || h > 17.5) { clock.mode = 'fixed'; clock.hour = 15; nightDefault = true } }
  const realHour = () => (Date.now() / 3600000 + 8) % 24   // 臺灣時間（UTC+8）
  const DAY_SECONDS = 600                                   // 「時間流動」模式：一天 10 分鐘
  const sunDir = new T.Vector3(0.4, 1, 0.5)
  const hourText = h => String(Math.floor(h) % 24).padStart(2, '0') + ':' + String(Math.floor((h % 1) * 60)).padStart(2, '0')
  const hourIcon = h => h >= 5 && h < 7 ? '🌅' : h >= 7 && h < 17 ? '☀️' : h >= 17 && h < 19 ? '🌇' : '🌙'
  function applyTime(force) {
    const h = clock.hour
    if (!force && Math.abs(h - clock.applied) < 0.004) return
    clock.applied = h
    let i = 0
    while (i < KEY.length - 2 && KEY[i + 1].h <= h) i++
    const a = KEY[i], b = KEY[i + 1], t = Math.max(0, Math.min(1, (h - a.h) / (b.h - a.h))), mix = (x, y) => x + (y - x) * t
    const bg = a.bg.clone().lerp(b.bg, t)
    scene.background = bg; scene.fog.color.copy(bg)
    hemi.color.copy(a.sky).lerp(b.sky, t); hemi.groundColor.copy(a.gnd).lerp(b.gnd, t); hemi.intensity = mix(a.hemi, b.hemi)
    sun.color.copy(a.sun).lerp(b.sun, t); sun.intensity = mix(a.power, b.power)
    const glow = mix(a.glow, b.glow), lamp = mix(a.lamp, b.lamp)
    for (const m of wallMats) m.emissiveIntensity = glow
    shopMat.emissiveIntensity = glow * 1.15
    signGlow = glow * 0.8; for (const n of shopsAlive) for (const m of n.shop.mats) m.emissiveIntensity = signGlow
    spriteTint = a.tint.clone().lerp(b.tint, t); for (const m of tinted) m.color.copy(spriteTint)
    lantern.intensity = lamp * 60
    poolMat.opacity = lamp * 0.6; bulbMat.color.set(0x8a8f98).lerp(new T.Color(0xfff0c0), lamp)
    scene.fog.near = mix(140, 90) * (1 - lamp) + 90 * lamp; scene.fog.far = 620 - lamp * 160
    // 太陽從東邊（+X）升起、偏南走、西邊落下；夜裡換月亮走同一條弧線
    const day = h >= 5.4 && h < 18.8, arc = (day ? (h - 5.4) / 13.4 : ((h - 18.8 + 24) % 24) / 10.6) * Math.PI
    sunDir.set(Math.cos(arc), Math.max(0.2, Math.sin(arc) * 1.35), 0.55).normalize()
    const flatLen = Math.hypot(sunDir.x, sunDir.z)
    layTreeShadows(-sunDir.x / flatLen, -sunDir.z / flatLen, Math.min(2.2, flatLen / sunDir.y * 0.55))
    treeShadeMat.opacity = 0.18 + Math.min(1, sun.intensity / 2.2) * 0.4
    document.body.style.background = '#' + bg.getHexString()
    $('bTime').textContent = `${hourIcon(h)} ${hourText(h)}`
    if (!$('timePanel').hidden) refreshTimePanel()
  }
  function refreshTimePanel() {
    for (const b of $('timePanel').querySelectorAll('button')) b.classList.toggle('on', b.dataset.mode === clock.mode)
    if (document.activeElement !== $('timeSlider')) $('timeSlider').value = clock.hour
    $('timeNote').textContent = { real: '跟著現在的臺灣時間走。', flow: '時間流動中：一天約 10 分鐘。', fixed: '時間停在 ' + hourText(clock.hour) + '，拖曳滑桿可調整。' }[clock.mode]
  }
  function setClock(mode, hour) {
    clock.mode = mode
    if (hour != null) clock.hour = hour
    if (mode === 'real') clock.hour = realHour()
    store.set('toufen.time', { mode: clock.mode, hour: clock.hour })
    applyTime(true); refreshTimePanel()
  }
  $('bTime').onclick = () => { $('timePanel').hidden = !$('timePanel').hidden; refreshTimePanel() }
  $('timePanel').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setClock(b.dataset.mode) })
  $('timeSlider').oninput = e => setClock('fixed', +e.target.value)
  if (clock.mode === 'real') clock.hour = realHour()

  // ---------- 鏡頭與輸入 ----------
  // 鏡頭永遠以主角為中心；只開放小範圍的俯仰與縮放，避免轉到看不見人
  const HOME = { yaw: 0.35, pitch: 0.66 }, PITCH = [0.52, 0.95], ZOOM = [0.65, 1.5]
  function resetCamera() { yaw = HOME.yaw; pitch = HOME.pitch; zoom = 1 }
  let yaw = HOME.yaw, pitch = HOME.pitch, zoom = 1, started = false, talking = null, modalOpen = false
  const keys = new Set()
  let stick = [0, 0], drag = null
  const locked = () => !started || talking || modalOpen
  function resize() { cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight) }
  addEventListener('resize', resize); resize()
  addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT') { if (e.key === 'Escape') e.target.blur(); return }
    if (e.altKey || e.ctrlKey || e.metaKey) return
    const k = e.key.toLowerCase()
    if (k === 'escape') { if (talking) endTalk(); else if (modalOpen) closeModal(); return }
    if (!started) { if (k === 'enter') enter(); return }
    if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', ' '].includes(k)) e.preventDefault()
    if (e.repeat) return
    if ((k === 'e' || k === 'enter') && !modalOpen) { if (talking) skipLine(); else interact() }
    if (k === 't') setClock({ real: 'flow', flow: 'fixed', fixed: 'real' }[clock.mode])
    if (k === 'm' && !talking) modalOpen ? closeModal() : openMap()
    if (k === 'b' && !talking) modalOpen ? closeModal() : openBag()
    if (k === 'f') document.body.classList.toggle('nodof')
    if (k === 'r') { resetCamera(); toast('鏡頭已回正') }
    keys.add(k)
  })
  // 按 E 或點畫面上的提示：離開建物、進入建物、或和最近的店員說話（手機沒有鍵盤，全靠點提示）
  function interact() {
    if (exitNow && !nearest) leaveBuilding()
    else if (doorNow && (!nearest || doorNow.dist + 2.2 < Math.hypot(nearest.x - hero.x, nearest.z - hero.z))) enterBuilding(doorNow.door)
    else if (nearest) startTalk(nearest)
  }
  const TOUCH = matchMedia('(pointer: coarse)').matches, KEY_HINT = TOUCH ? '<kbd>點一下</kbd>' : '<kbd>E</kbd>'
  addEventListener('keyup', e => keys.delete(e.key.toLowerCase()))
  addEventListener('blur', () => { keys.clear(); stick = [0, 0] })
  const cv = renderer.domElement
  cv.addEventListener('wheel', e => { e.preventDefault(); zoom = Math.max(ZOOM[0], Math.min(ZOOM[1], zoom * Math.exp(e.deltaY * 0.001))) }, { passive: false })
  // 兩指捏合縮放（手機）；單指拖曳旋轉
  const fingers = new Map()
  let pinch = 0
  const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]) }
  cv.addEventListener('pointerdown', e => { fingers.set(e.pointerId, [e.clientX, e.clientY]); drag = [e.clientX, e.clientY]; cv.setPointerCapture(e.pointerId); if (fingers.size === 2) pinch = spread() })
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) cv.addEventListener(ev, e => { fingers.delete(e.pointerId); pinch = 0 })
  cv.addEventListener('pointermove', e => {
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, [e.clientX, e.clientY])
    if (fingers.size === 2 && pinch) { const d = spread(); zoom = Math.max(ZOOM[0], Math.min(ZOOM[1], zoom * pinch / Math.max(1, d))); pinch = d; drag = null; return }
    if (!drag) return
    yaw -= (e.clientX - drag[0]) * 0.004; pitch = Math.max(PITCH[0], Math.min(PITCH[1], pitch + (e.clientY - drag[1]) * 0.003))
    drag = [e.clientX, e.clientY]
  })
  cv.addEventListener('lostpointercapture', () => { drag = null })
  cv.addEventListener('pointerup', () => { drag = null })
  const pad = $('pad')
  pad.addEventListener('pointerdown', e => { pad.setPointerCapture(e.pointerId); padMove(e) })
  pad.addEventListener('pointermove', e => { if (pad.hasPointerCapture(e.pointerId)) padMove(e) })
  pad.addEventListener('lostpointercapture', () => { stick = [0, 0]; pad.firstElementChild.style.transform = '' })
  function padMove(e) {
    const r = pad.getBoundingClientRect(), x = e.clientX - r.left - 54, z = e.clientY - r.top - 54, d = Math.max(34, Math.hypot(x, z))
    stick = [x / d, z / d]; pad.firstElementChild.style.transform = `translate(${stick[0] * 34}px,${stick[1] * 34}px)`
  }

  // ---------- 小地圖 ----------
  const MAP_FILL = { park: '#9fcf7a', parking: '#b4b6b9', school: '#e2d2ab', farm: '#c2d98a', plaza: '#e0d6bf', dirt: '#ccb38c' }
  const mapW = B.X - B.x, mapH = B.Z - B.z
  const MS = 0.5   // 底圖每公尺 0.5 像素
  const mapCanvas = canvas(Math.round(mapW * MS), Math.round(mapH * MS), c => {
    c.fillStyle = '#ece6d8'; c.fillRect(0, 0, mapW, mapH)
    c.scale(MS, MS); c.translate(-B.x, -B.z)
    const path = pts => { c.beginPath(); pts.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])) }
    for (const a of W.areas) { path(a.outline); c.closePath(); c.fillStyle = MAP_FILL[a.kind]; c.fill() }
    c.lineCap = c.lineJoin = 'round'
    for (const w of W.water) { path(w.pts); c.strokeStyle = '#7fbfe6'; c.lineWidth = w.width; c.stroke() }
    for (const r of W.roads) { path(r.pts); c.strokeStyle = r.kind === 'motorway' ? '#d0aa60' : r.kind === 'walk' ? '#d6cdb8' : '#ffffff'; c.lineWidth = r.width; c.stroke() }
    for (const b of W.buildings) { path(b.outline); c.closePath(); c.fillStyle = b.src === 'osm' ? '#8d8274' : '#c4baa9'; c.fill() }
  })
  const mini = $('mini'), mctx = mini.getContext('2d')
  function drawDots(ctx, scale, ox, oz) {
    for (const n of npcs) { ctx.fillStyle = n.sells ? '#e0452f' : '#3b6fd8'; ctx.beginPath(); ctx.arc((n.x - ox) * scale, (n.z - oz) * scale, Math.max(2.2, 3 * scale), 0, 7); ctx.fill() }
  }
  function drawHeroDot(ctx, x, z, size) {
    ctx.save(); ctx.translate(x, z); ctx.rotate(-yaw)
    ctx.fillStyle = '#ffcf5a'; ctx.strokeStyle = '#171b33'; ctx.lineWidth = 2
    ctx.beginPath(); ctx.moveTo(0, -size * 1.5); ctx.lineTo(size, size); ctx.lineTo(-size, size); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore()
  }
  function drawMini() {
    const span = 150, s = mini.width / span
    mctx.imageSmoothingEnabled = true
    mctx.fillStyle = '#ece6d8'; mctx.fillRect(0, 0, mini.width, mini.height)
    mctx.drawImage(mapCanvas, (hero.x - B.x - span / 2) * MS, (hero.z - B.z - span / 2) * MS, span * MS, span * MS, 0, 0, mini.width, mini.height)
    for (let i = -10; i <= 10; i++) for (let j = -10; j <= 10; j++) { const cell = npcCells.get((Math.floor(hero.x / 8) + i) * 4099 + Math.floor(hero.z / 8) + j); if (cell) for (const n of cell) { mctx.fillStyle = n.sells ? '#e0452f' : '#3b6fd8'; mctx.beginPath(); mctx.arc((n.x - hero.x + span / 2) * s, (n.z - hero.z + span / 2) * s, 3, 0, 7); mctx.fill() } }
    drawHeroDot(mctx, mini.width / 2, mini.height / 2, 6)
  }

  // ---------- 介面：提示、對話、商店 ----------
  let toastTimer
  function toast(text) { const t = $('toast'); t.textContent = text; t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 1800) }
  function refreshMoney() { $('money').textContent = save.money.toLocaleString(); $('shopMoney').textContent = '錢包 NT$ ' + save.money.toLocaleString() }
  const DAY = { Mo: '週一', Tu: '週二', We: '週三', Th: '週四', Fr: '週五', Sa: '週六', Su: '週日', PH: '國定假日', off: '公休' }
  const hoursText = h => h === '24/7' ? '24 小時營業' : h.replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su|PH|off)\b/g, m => DAY[m]).replace(/-/g, '–').replace(/;\s*/g, '；').replace(/,/g, '、')

  let typer = null, fullLine = ''
  function say(text) {
    clearInterval(typer); fullLine = text
    const el = $('line'); el.textContent = ''
    let i = 0
    typer = setInterval(() => { el.textContent = fullLine.slice(0, ++i); if (i >= fullLine.length) clearInterval(typer) }, 28)
  }
  function skipLine() { clearInterval(typer); $('line').textContent = fullLine }
  $('dialog').addEventListener('click', e => { if (e.target.id !== 'bye') skipLine() })

  function renderGoods(n) {
    const ul = $('goods')
    if (!n.sells) { ul.innerHTML = '<li class="empty">這裡不販售商品，只能問問資訊。</li>'; return }
    ul.innerHTML = n.goods.map((g, i) => {
      const own = save.bag[n.id + '|' + g.name]?.qty || 0
      return `<li><span class="ico">${g.icon}</span><span class="nm">${esc(g.name)}<small>NT$ ${g.price}</small></span>${own ? `<span class="own">已有 ${own}</span>` : ''}<button data-i="${i}" ${save.money < g.price ? 'disabled title="錢不夠"' : ''}>購買</button></li>`
    }).join('')
  }
  $('goods').addEventListener('click', e => {
    const btn = e.target.closest('button'); if (!btn || !talking) return
    const n = talking, g = n.goods[+btn.dataset.i]
    if (save.money < g.price) { say('哎呀，錢好像不太夠喔。'); return }
    save.money -= g.price
    const key = n.id + '|' + g.name
    save.bag[key] = { name: g.name, icon: g.icon, price: g.price, shop: n.name, qty: (save.bag[key]?.qty || 0) + 1 }
    store.set('toufen.save', save)
    refreshMoney(); renderGoods(n)
    say(`${g.name}，一共 ${g.price} 元。謝謝惠顧！`)
    toast(`${g.icon} ${g.name} 已放進背包`)
  })
  function startTalk(n) {
    talking = n; keys.clear()
    n.faceNow = Math.atan2(hero.x - n.x, hero.z - n.z)
    $('shopIcon').textContent = n.icon; $('shopName').textContent = n.name; $('shopLabel').textContent = n.label
    const rows = [
      n.addr && ['地址', n.addr],
      n.road && ['位置', n.road + '旁'],
      n.hours && ['營業時間', hoursText(n.hours)],
      n.phone && ['電話', n.phone],
      n.cuisine && ['料理', n.cuisine.replace(/_/g, ' ').replace(/;/g, '、')],
      n.web && /^https?:\/\//.test(n.web) && ['網站', `<a href="${esc(n.web)}" target="_blank" rel="noopener noreferrer">${esc(n.web)}</a>`, true],
      n.full && ['完整店名', n.full],
    ].filter(Boolean)
    $('shopInfo').innerHTML = rows.map(([k, v, raw]) => `<dt>${k}</dt><dd>${raw ? v : esc(v)}</dd>`).join('')
    // 分享這家店的連結、回報資料有誤（開 GitHub issue，內容先填好）、原始資料出處
    const issue = 'https://github.com/gwp4-studio/3d-toufen/issues/new?title=' + encodeURIComponent('資料有誤：' + n.name) + '&body=' + encodeURIComponent(`店名：${n.name}\n編號：${n.id}\n地址：${n.addr || '（無）'}\n資料來源：${n.from || ''}\n\n哪裡不對（店名、位置、分類、已歇業…）：\n`)
    $('shopActions').innerHTML = `<button id="shopShare">🔗 複製這家店的連結</button><a href="${esc(issue)}" target="_blank" rel="noopener noreferrer">✏️ 回報資料有誤</a>` + (n.link ? `<a href="${esc(n.link)}" target="_blank" rel="noopener noreferrer">原始資料</a>` : '')
    $('shopShare').onclick = () => { const url = location.origin + location.pathname + '#shop=' + encodeURIComponent(n.id); (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => toast('連結已複製，貼給朋友就能直接來到這家店'), () => { location.hash = 'shop=' + encodeURIComponent(n.id); toast('連結在網址列，請自行複製') }) }
    $('goodsHead').hidden = !n.sells
    renderGoods(n); refreshMoney()
    const pc = $('portrait').getContext('2d'); pc.imageSmoothingEnabled = false
    pc.clearRect(0, 0, 64, 64); S.paint(pc, n.look, 0, 0, 0, -6, 4)
    $('speaker').textContent = `${n.name} · ${n.sells ? '店員' : '服務人員'}`
    $('talk').hidden = false; $('prompt').hidden = true
    say((avatar.name ? avatar.name + '，' : '') + n.greeting)
  }
  function endTalk() { if (!talking) return; talking.faceNow = talking.face; talking = null; clearInterval(typer); $('talk').hidden = true }
  $('bye').onclick = endTalk; $('shopClose').onclick = endTalk
  $('prompt').onclick = () => { if (started && !talking && !modalOpen) interact() }

  // ---------- 背包、地圖 ----------
  function openModal(title, html) { modalOpen = true; keys.clear(); $('modalTitle').textContent = title; $('modalBody').innerHTML = html; $('modal').hidden = false }
  function closeModal() { modalOpen = false; $('modal').hidden = true }
  $('modalClose').onclick = closeModal
  $('modal').addEventListener('pointerdown', e => { if (e.target.id === 'modal') closeModal() })
  function openBag() {
    const items = Object.values(save.bag)
    const total = items.reduce((s, i) => s + i.price * i.qty, 0)
    openModal('🎒 背包', (items.length
      ? `<ul class="bag">${items.map(i => `<li><span>${i.icon}</span><span>${esc(i.name)}<small>${esc(i.shop)}</small></span><span>× ${i.qty}</span></li>`).join('')}</ul>`
      : '<p class="muted">背包是空的。走到商家店員旁邊按 E 對話，就能買東西。</p>')
      + `<p class="muted">已花費 NT$ ${total.toLocaleString()}　錢包剩 NT$ ${save.money.toLocaleString()}　·　商品與價格皆為示意，不是真實交易。</p>
         <footer><button id="resetSave">清空背包並重置錢包</button></footer>`)
    $('resetSave').onclick = () => { save = { money: 1000, bag: {}, stamps: save.stamps }; store.set('toufen.save', save); refreshMoney(); openBag() }
  }
  function warp(x, z, msg) {
    const p = findStand(x, z)
    if (!p) { toast('那裡站不上去'); return }
    hero.x = p[0]; hero.z = p[1]; closeModal(); if (msg) toast(msg)
  }
  // 最常見的幾種行業，當成搜尋的快捷鈕
  const CHIPS = (() => { const c = new Map(); for (const n of npcs) c.set(n.label, (c.get(n.label) || 0) + 1); return [...c].sort((a, b) => b[1] - a[1]).slice(0, 8).map(e => e[0]) })()
  // 帶路：設定目的地後，畫面上方顯示方向箭頭與距離，走到就自動結束
  let guide = null
  function setGuide(name, x, z) { guide = { name, x, z }; closeModal(); $('guide').hidden = false; toast(`目的地：${name}，跟著上方箭頭走`) }
  function clearGuide() { guide = null; $('guide').hidden = true }
  $('guideStop').onclick = clearGuide
  const gv0 = new T.Vector3(), gv1 = new T.Vector3()
  function tickGuide() {
    if (!guide || inside) { $('guide').hidden = true; return }
    const dx = guide.x - hero.x, dz = guide.z - hero.z, d = Math.hypot(dx, dz)
    if (d < 7) { toast(`到了：${guide.name}`); clearGuide(); return }
    $('guide').hidden = false
    const gy = H(hero.x, hero.z)
    gv0.set(hero.x, gy, hero.z).project(cam); gv1.set(hero.x + dx / d * 6, gy, hero.z + dz / d * 6).project(cam)
    const ang = Math.atan2(-(gv1.y - gv0.y) * innerHeight, (gv1.x - gv0.x) * innerWidth)
    $('guideArrow').style.transform = `rotate(${ang}rad)`
    $('guideText').textContent = `${guide.name} · ${d < 1000 ? Math.round(d / 5) * 5 + ' m' : (d / 1000).toFixed(1) + ' km'}`
  }
  // 集章：走到地圖上的地點附近就蓋章
  function refreshStamps() { $('bStamp').textContent = `📍 ${Object.keys(save.stamps).length}/${W.spots.length}` }
  function tickStamps() {
    for (const [name, x, z] of W.spots) if (!save.stamps[name] && Math.hypot(x - hero.x, z - hero.z) < 28) {
      save.stamps[name] = 1; store.set('toufen.save', save); refreshStamps()
      const got = Object.keys(save.stamps).length
      toast(got === W.spots.length ? `📍 集章完成！${W.spots.length} 個地點都走到了` : `📍 蓋章：${name}（${got}/${W.spots.length}）`)
    }
  }
  // 操作說明與新手引導
  function openHelp() {
    openModal('❓ 操作說明', `<ul class="helplist">
      <li><b>移動</b>${TOUCH ? '左下角搖桿' : 'WASD 或方向鍵，按住 Shift 跑步'}</li>
      <li><b>鏡頭</b>${TOUCH ? '單指拖曳旋轉，兩指捏合縮放' : '拖曳旋轉，滾輪縮放，R 回正'}</li>
      <li><b>對話</b>走到店口前${TOUCH ? '點畫面上的提示' : '按 E（或點畫面上的提示）'}；紅框名牌的店有示意商品</li>
      <li><b>進出建物</b>走到門口${TOUCH ? '點提示' : '按 E'}</li>
      <li><b>找路</b>🗺️ 地圖裡搜尋店家並設定目的地，跟著箭頭走</li>
      <li><b>集章</b>走到地圖上的 ${W.spots.length} 個地點會自動蓋章，目前 ${Object.keys(save.stamps).length} 個</li>
      <li><b>時間</b>右上角時鐘可切換現實時間、時間流動或固定時刻</li></ul>
      <label class="toggle"><input type="checkbox" id="dofToggle" ${document.body.classList.contains('nodof') ? '' : 'checked'}> 畫面上下的景深模糊</label>
      <p class="muted">商家名稱與位置來自開放圖資，可能過時或有誤；商品與價格是虛構示意，無法購買。</p>`)
    $('dofToggle').onchange = e => { document.body.classList.toggle('nodof', !e.target.checked); store.set('toufen.nodof', !e.target.checked) }
  }
  function coach(step = 0) {
    const steps = [
      ['👋 歡迎來到頭份', `這是用開放圖資生成的頭份市區，可以自由走動。<br><br><b>移動：</b>${TOUCH ? '左下角搖桿' : 'WASD 或方向鍵（Shift 跑步）'}<br><b>鏡頭：</b>${TOUCH ? '單指拖曳旋轉、兩指縮放' : '拖曳旋轉、滾輪縮放'}` + (nightDefault && clock.mode === 'fixed' ? '<br><br>現在是晚上，先幫你調成下午的光線，比較看得清楚。<br><button id="coachNight" class="btn">🌙 改看現在的夜景（窗戶和招牌會亮）</button>' : '')],
      ['🏪 逛逛店家', `店員站在店口裡面。走到店口前，${TOUCH ? '點畫面上的提示' : '按 <kbd>E</kbd>'}就能聊天、看商家資訊。<br><br>商品與價格是示意的，不是真的購物。`],
      ['🗺️ 找路與集章', `右上角「地圖」可以搜尋店家並設定目的地，畫面上會出現箭頭帶路。<br><br>走到地圖上的 ${W.spots.length} 個地點會自動蓋章，看看能走到幾個。<br><br>忘記怎麼操作時，按右上角的 ❓。`],
    ]
    if (step >= steps.length) { closeModal(); store.set('toufen.seen', 1); return }
    openModal(steps[step][0], `<p class="coach">${steps[step][1]}</p><footer><span class="muted">${step + 1} / ${steps.length}</span><button id="coachSkip">略過</button><button id="coachNext" class="primary">${step + 1 < steps.length ? '下一步' : '開始逛'}</button></footer>`)
    $('coachNext').onclick = () => coach(step + 1); $('coachSkip').onclick = () => coach(steps.length)
    if ($('coachNight')) $('coachNight').onclick = () => { setClock('real'); coach(step) }
  }
  $('bHelp').onclick = openHelp; $('bStamp').onclick = openMap
  if (store.get('toufen.nodof', false)) document.body.classList.add('nodof')
  function openMap() {
    const LIMIT = 120
    const list = q => {
      const hit = n => !q || (n.name + n.label + (n.road || '')).toLowerCase().includes(q)
      const rows = (items, more) => items.slice(0, LIMIT).map(([n, i]) => `<div class="row"><button data-npc="${i}">${n.icon} ${esc(n.name)}</button><button class="tp" data-npc="${i}" data-tp="1" title="直接移動過去">⚡</button></div>`).join('') + (items.length > LIMIT ? `<p class="muted">還有 ${items.length - LIMIT} ${more}，請用搜尋縮小範圍（可輸入店名、行業或路名）。</p>` : '')
      const all = npcs.map((n, i) => [n, i]).filter(([n]) => hit(n)), shops = all.filter(([n]) => n.sells), others = all.filter(([n]) => !n.sells)
      return `<h3>地點</h3>` + W.spots.map((s, i) => !q || s[0].toLowerCase().includes(q) ? `<div class="row"><button data-spot="${i}">${save.stamps[s[0]] ? '✅' : '📍'} ${esc(s[0])}</button><button class="tp" data-spot="${i}" data-tp="1" title="直接移動過去">⚡</button></div>` : '').join('')
        + `<h3>商家（${shops.length}）</h3>` + rows(shops, '家') + `<h3>機關與服務（${others.length}）</h3>` + rows(others, '處')
    }
    openModal('🗺️ 頭份市區地圖', `<div class="maprow"><div><canvas id="bigmap" width="${mapCanvas.width}" height="${mapCanvas.height}"></canvas>
      <p class="muted">點右側清單設定目的地，畫面上會出現箭頭帶路；按 ⚡ 或點地圖則直接移動過去。紅點是商家，藍點是機關與服務，藍色方塊是公車站。北方朝上。</p></div>
      <div class="maplist"><input id="mapSearch" placeholder="搜尋店名、行業或路名…" autocomplete="off"><div id="mapChips">${CHIPS.map(c => `<button data-q="${c}">${c}</button>`).join('')}</div><div id="mapItems" class="maplist">${list('')}</div></div></div>`)
    const big = $('bigmap'), c = big.getContext('2d'), mx = x => (x - B.x) * MS, mz = z => (z - B.z) * MS
    c.drawImage(mapCanvas, 0, 0)
    for (const n of npcs) { c.fillStyle = n.sells ? '#e0452f' : '#3b6fd8'; c.fillRect(mx(n.x) - 1.5, mz(n.z) - 1.5, 3, 3) }
    const named = new Map()
    for (const r of W.roads) { if (!r.name || !['main', 'street'].includes(r.kind)) continue; for (let i = 1; i < r.pts.length; i++) { const l = Math.hypot(r.pts[i][0] - r.pts[i - 1][0], r.pts[i][1] - r.pts[i - 1][1]); if (!named.has(r.name) || named.get(r.name).l < l) named.set(r.name, { l, a: r.pts[i - 1], b: r.pts[i] }) } }
    c.font = '12px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineWidth = 3; c.strokeStyle = '#ffffffcc'; c.fillStyle = '#4a4638'
    for (const [name, { a, b, l }] of named) { if (l * MS < name.length * 9) continue; let ang = Math.atan2(b[1] - a[1], b[0] - a[0]); if (Math.cos(ang) < 0) ang += Math.PI; c.save(); c.translate(mx((a[0] + b[0]) / 2), mz((a[1] + b[1]) / 2)); c.rotate(ang); c.strokeText(name, 0, 0); c.fillText(name, 0, 0); c.restore() }
    c.textAlign = 'left'; c.textBaseline = 'alphabetic'
    for (const p of W.props) if (p.t === 'bus') { c.fillStyle = '#1f6fb2'; c.fillRect(mx(p.x) - 2.5, mz(p.z) - 2.5, 5, 5) }
    c.font = 'bold 14px sans-serif'; c.lineWidth = 4; c.strokeStyle = '#fff'; c.fillStyle = '#171b33'
    for (const [name, x, z] of W.spots) { c.beginPath(); c.arc(mx(x), mz(z), 4, 0, 7); c.fill(); c.strokeText(name, mx(x) + 7, mz(z) + 5); c.fillText(name, mx(x) + 7, mz(z) + 5) }
    drawHeroDot(c, mx(hero.x), mz(hero.z), 10)
    big.onclick = e => { const r = big.getBoundingClientRect(); warp(B.x + (e.clientX - r.left) / r.width * mapW, B.z + (e.clientY - r.top) / r.height * mapH) }
    $('mapSearch').oninput = e => { $('mapItems').innerHTML = list(e.target.value.trim().toLowerCase()) }
    $('mapItems').onclick = e => {
      const b = e.target.closest('button'); if (!b) return
      const tp = b.dataset.tp
      if (b.dataset.spot) { const s = W.spots[+b.dataset.spot]; tp ? warp(s[1], s[2], '來到 ' + s[0]) : setGuide(s[0], s[1], s[2]) }
      else { const n = npcs[+b.dataset.npc], x = n.x + Math.sin(n.face) * 2.2, z = n.z + Math.cos(n.face) * 2.2; tp ? warp(x, z, '來到 ' + n.name) : setGuide(n.name, x, z) }
    }
    $('mapChips').onclick = e => { const b = e.target.closest('button'); if (!b) return; $('mapSearch').value = b.dataset.q; $('mapItems').innerHTML = list(b.dataset.q.toLowerCase()) }
  }
  $('bBag').onclick = openBag; $('bMap').onclick = openMap; mini.onclick = openMap
  $('bAvatar').onclick = () => { endTalk(); closeModal(); showAvatar() }

  // ---------- Avatar 設定 ----------
  let viewDir = 0, viewTick = 0
  const GROUPS = [['skin', '膚色', 'sw'], ['style', '髮型', 'txt'], ['hair', '髮色', 'sw'], ['top', '上衣', 'sw'], ['bottom', '褲子', 'sw'], ['acc', '配件', 'txt'], ['accColor', '配件顏色', 'sw']]
  function renderOptions() {
    $('aOptions').innerHTML = GROUPS.map(([key, title, kind]) => `<div class="field"><span>${title}</span><div class="opts" data-key="${key}">` + AV[key].map((v, i) => {
      const value = key === 'style' ? i : key === 'acc' ? v[0] : v, text = key === 'style' ? v : key === 'acc' ? v[1] : ''
      const on = avatar[key] === value ? ' on' : ''
      return kind === 'sw' ? `<button type="button" class="sw${on}" data-v="${value}" style="background:#${v}" aria-label="${title} ${i + 1}"></button>` : `<button type="button" class="${on.trim()}" data-v="${value}">${text}</button>`
    }).join('') + '</div></div>').join('')
  }
  $('aOptions').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return
    const key = b.parentElement.dataset.key
    avatar[key] = key === 'style' ? +b.dataset.v : b.dataset.v
    renderOptions()
  })
  $('aRandom').onclick = () => { avatar = randomAvatar($('aName').value.trim()); renderOptions() }
  $('turnL').onclick = () => { viewDir = [1, 3, 0, 2][viewDir] }   // 下→左→上→右
  $('turnR').onclick = () => { viewDir = [2, 0, 3, 1][viewDir] }
  function showAvatar() { started = false; keys.clear(); $('aName').value = avatar.name; renderOptions(); $('avatar').hidden = false; $('hud').hidden = true; $('aEnter').textContent = '進入頭份 ▶' }
  function enter() {
    avatar.name = $('aName').value.trim().slice(0, 12)
    store.set('toufen.avatar', avatar)
    dressHero(); refreshMoney()
    $('avatar').hidden = true; $('hud').hidden = false; started = true; resetCamera()
    $('aName').blur()
    refreshStamps()
    // 分享連結：#shop=商家編號 會直接來到那家店門口
    const m = /shop=([^&]+)/.exec(location.hash), linked = m && npcs.find(n => n.id === decodeURIComponent(m[1]))
    if (linked && !linkUsed) { linkUsed = true; warp(linked.x + Math.sin(linked.face) * 2.6, linked.z + Math.cos(linked.face) * 2.6, '來到 ' + linked.name) }
    else toast(`歡迎來到頭份${avatar.name ? '，' + avatar.name : ''}！`)
    if (!store.get('toufen.seen', 0)) coach()
  }
  let linkUsed = false
  $('aEnter').onclick = enter
  const actx = $('avatarView').getContext('2d')
  function drawAvatarView(dt) {
    viewTick += dt
    actx.clearRect(0, 0, 160, 240)
    S.paint(actx, avatar, viewDir, [0, 1, 0, 2][Math.floor(viewTick * 5) % 4], 0, 0, 10)
  }

  // ---------- 主迴圈 ----------
  // ---------- 進入建物 ----------
  // 每棟有臨路面的建物，在主要門面中央有一個門。走到門口按 E 進去，室內依建物造型或店家行業布置；
  // 店員會站在櫃台後面，可以照常對話與購買。室內蓋在地圖範圍外，離開時回到原本的門口。
  const KIND_NAME = { shop: '透天住家', row: '街屋', apt: '公寓', tower: '大樓大廳', office: '辦公室', factory: '廠房', school: '教室', temple: '廟宇', house: '住家' }
  const doorHash = new Map()
  W.buildings.forEach((b, bi) => {
    // 沒有臨路面的建物（巷弄深處的獨棟等）把門開在最長的那一面
    const o = b.outline, e = b.fronts ? b.fronts[0] : o.reduce((best, p, k) => { const q = o[(k + 1) % o.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]); return L > best[1] ? [k, L] : best }, [0, 0])[0]
    let a2 = 0
    for (let k = 0; k < o.length; k++) { const p = o[k], q = o[(k + 1) % o.length]; a2 += p[0] * q[1] - q[0] * p[1] }
    const [ax, az] = o[e], [bx, bz] = o[(e + 1) % o.length], len = Math.hypot(bx - ax, bz - az), s = a2 > 0 ? 1 : -1
    if (len < 2.5) return
    const door = { bi, x: (ax + bx) / 2, z: (az + bz) / 2, nx: (bz - az) / len * s, nz: -(bx - ax) / len * s, len, area: Math.abs(a2) / 2 }
    const k = Math.floor(door.x / 30) * 4099 + Math.floor(door.z / 30)
    ;(doorHash.get(k) || doorHash.set(k, []).get(k)).push(door)
  })
  const staffOf = new Map()
  for (const n of npcs) if (n.bi != null) (staffOf.get(n.bi) || staffOf.set(n.bi, []).get(n.bi)).push(n)
  const doorNearHero = () => {
    let best = null, bd = 2.7
    const cx = Math.floor(hero.x / 30), cz = Math.floor(hero.z / 30)
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const d of doorHash.get((cx + i) * 4099 + cz + j) || []) {
      const dist = Math.hypot(d.x + d.nx * 0.8 - hero.x, d.z + d.nz * 0.8 - hero.z)
      if (dist < bd) { bd = dist; best = d }
    }
    return best && { door: best, dist: bd }
  }
  const buildingName = d => { const b = W.buildings[d.bi], st = staffOf.get(d.bi); return b.name || (st && st[0].name) || KIND_NAME[b.kind] || '建物' }
  const IO = [B.X + 3000, 0]
  function enterBuilding(door) {
    const b = W.buildings[door.bi], staff = (staffOf.get(door.bi) || []).slice(0, 3), r = lcg(door.bi * 977 + 5)
    const w = Math.max(7, Math.min(14, door.len)), d = Math.max(7, Math.min(12, Math.sqrt(door.area) * 0.9))
    const type = staff.length ? (FRONT[staff[0].cat] || 'office') : ({ house: 'home', shop: 'home', row: 'home', apt: 'home', tower: 'lobby', office: 'lobby', factory: 'works', school: 'class', temple: 'temple' }[b.kind] || 'home')
    const g = new Geo(), solids = []
    const box = (cx, cz, bw, bd, y0, y1, c, solid = true) => { g.box(IO[0] + cx, IO[1] + cz, bw, bd, y0, y1, col(c)); if (solid) solids.push([cx - bw / 2, cz - bd / 2, cx + bw / 2, cz + bd / 2]) }
    const rectAt = (cx, cz, rw, rd) => [[IO[0] + cx - rw / 2, IO[1] + cz - rd / 2], [IO[0] + cx + rw / 2, IO[1] + cz - rd / 2], [IO[0] + cx + rw / 2, IO[1] + cz + rd / 2], [IO[0] + cx - rw / 2, IO[1] + cz + rd / 2]]
    const FLOOR = { home: 'c9a878', works: '9a9c9f', class: 'd9c9a0', temple: 'b0483a', lobby: 'd8d4cc', eat: 'd9c4a0', stall: 'd9c4a0', drink: 'e6d8c4', conv: 'e8e8e2', market: 'e8e8e2', clinic: 'dfe8e4', bank: 'd6d2c8', beauty: 'e6d0d8' }
    g.poly(rectAt(0, -d / 2 + 8, 90, 90), 0, col('24222a'))                       // 房間外是暗的
    g.poly(rectAt(0, -d / 2 + 0.4, w, d + 0.8), 0.03, col(FLOOR[type] || 'ddd6c8'))
    g.poly(rectAt(0, -0.2, 1.8, 1.0), 0.05, col('b5563c'))                          // 門口踏墊
    const wallC = b.tint ? '#' + col(b.tint).lerp(col('f4f0e6'), 0.6).getHexString() : 'e8e2d6'
    box(0, -d - 0.15, w + 0.6, 0.3, 0, 3.2, wallC, false); box(-w / 2 - 0.15, -d / 2, 0.3, d, 0, 3.2, wallC, false); box(w / 2 + 0.15, -d / 2, 0.3, d, 0, 3.2, wallC, false)
    box(0, -d - 0.02, w, 0.06, 0, 0.9, '#' + col(b.tint || 'cccccc').multiplyScalar(0.7).getHexString(), false)   // 後牆腰線
    const GOODS = ['d9534f', '3b7dd8', '39a36b', 'e0a030', '8a5bc4', 'e86a9a', '2f9aa8', 'f0f0ea']
    const shelf = (cx, cz, len, alongX) => { const [sw, sd] = alongX ? [len, 0.6] : [0.6, len]; box(cx, cz, sw, sd, 0, 1.5, '8a6a4a'); for (let k = 0; k < 3; k++) box(cx, cz, sw * 0.94, sd * 0.94, 1.5 + k * 0.0, 1.56, 'f0f0ea', false); const n = Math.floor(len / 0.5); for (let k = 0; k < n; k++) { const t = (k + 0.5) / n - 0.5; box(cx + (alongX ? t * len : 0), cz + (alongX ? 0 : t * len), 0.34, 0.34, 1.56, 1.9, GOODS[Math.floor(r() * GOODS.length)], false) } }
    const table = (cx, cz) => { box(cx, cz, 1.0, 1.0, 0.68, 0.76, 'a8794f'); box(cx, cz, 0.2, 0.2, 0, 0.68, '6b4a2f', false); for (const [sx, sz] of [[-0.85, 0], [0.85, 0], [0, 0.85], [0, -0.85]]) box(cx + sx, cz + sz, 0.38, 0.38, 0, 0.45, ['d9534f', '3b7dd8', 'e0a030', '39a36b'][Math.floor(r() * 4)], false) }
    const chairRow = (x, z0, n) => { for (let k = 0; k < n; k++) { box(x, z0 - k * 0.75, 0.55, 0.55, 0, 0.45, '5a7fa8'); box(x - 0.25 * Math.sign(x), z0 - k * 0.75, 0.08, 0.55, 0.45, 0.95, '5a7fa8', false) } }
    const plant = (x, z) => { box(x, z, 0.45, 0.45, 0, 0.4, 'b06a48'); box(x, z, 0.7, 0.7, 0.4, 1.3, '4f8f4a', false) }
    // 櫃台與店員
    const people = []
    staff.forEach((n, i) => {
      const cx = (i - (staff.length - 1) / 2) * Math.min(3.4, (w - 2) / staff.length)
      box(cx, -d + 2.3, 2.4, 0.7, 0, 1.0, type === 'bank' || type === 'clinic' ? 'e6e2d8' : '9a6a3f'); box(cx + 0.8, -d + 2.3, 0.4, 0.35, 1.0, 1.3, '2a2d33', false)
      const pr = Object.create(n); pr.x = IO[0] + cx; pr.z = IO[1] - d + 1.35; pr.faceNow = 0
      pr.sprite = character(n.look); pr.group = new T.Group(); pr.group.add(pr.sprite, blob()); pr.group.position.set(pr.x, 0, pr.z); scene.add(pr.group)
      people.push(pr)
    })
    if (['conv', 'market', 'retail', 'drug', 'tech', 'bakery', 'clothes', 'optic', 'estate'].includes(type)) {
      shelf(-w / 2 + 0.5, -d / 2 + 0.6, d - 4.2, false); shelf(w / 2 - 0.5, -d / 2 + 0.6, d - 4.2, false)
      for (let x = -w / 2 + 2.6; x < w / 2 - 2.4; x += 2.4) if (Math.abs(x) > 1.1) shelf(x, -d / 2 + 0.9, Math.max(1.5, d - 6.2), false)
    } else if (['eat', 'stall', 'drink', 'neon'].includes(type)) {
      for (let x = -w / 2 + 1.8; x <= w / 2 - 1.8; x += 2.9) for (let z = -1.9; z > -d + 4.3; z -= 2.8) if (Math.abs(x) > 1.0 || z < -3) table(x, z)
      box(-w / 2 + 1.5, -d + 0.55, 2.6, 0.7, 0, 0.9, 'cfd6dc'); box(-w / 2 + 1.5, -d + 0.4, 0.7, 0.4, 0.9, 1.5, '8c8f93', false)
    } else if (type === 'temple') {
      box(0, -d + 0.8, 3.6, 1.1, 0, 1.2, '8a1f1f'); box(0, -d + 0.6, 2.4, 0.6, 1.2, 2.5, 'c9a03a', false); box(0, -d + 0.62, 1.0, 0.5, 1.5, 2.3, '7a1f1f', false)
      box(0, -d + 2.8, 1.8, 0.8, 0, 0.9, '6b2a1a'); box(0, -d + 2.8, 0.5, 0.5, 0.9, 1.15, 'c9a03a', false)
      for (const x of [-w / 2 + 1, w / 2 - 1]) { box(x, -d + 1.2, 0.5, 0.5, 0, 2.6, 'a8281e'); box(x, -2.2, 0.6, 0.6, 2.2, 2.9, 'd62a1e', false) }
    } else if (type === 'home') {
      box(-w / 2 + 0.6, -d / 2 + 0.8, 0.9, 2.4, 0, 0.5, '7a6a8a'); box(-w / 2 + 0.25, -d / 2 + 0.8, 0.25, 2.4, 0.5, 1.0, '6a5a7a', false)
      box(-w / 2 + 2.3, -d / 2 + 0.8, 1.0, 1.4, 0, 0.42, 'a8794f')
      box(w / 2 - 0.4, -d / 2 + 0.8, 0.5, 2.0, 0, 0.6, '4a3f35'); box(w / 2 - 0.35, -d / 2 + 0.8, 0.1, 1.5, 0.75, 1.6, '15151a', false)
      box(-w / 2 + 1.3, -d + 1.2, 2.0, 1.7, 0, 0.5, 'dfe6ee'); box(-w / 2 + 0.5, -d + 1.2, 0.5, 1.2, 0.5, 0.65, 'f4f4f0', false)
      box(w / 2 - 0.8, -d + 0.45, 1.4, 0.6, 0, 2.0, '8a6a4a'); box(0.6, -d + 0.45, 2.6, 0.6, 0, 0.9, 'cfd6dc'); box(1.2, -d + 0.4, 0.6, 0.45, 0.9, 1.7, 'e8e8e4', false)
      plant(w / 2 - 0.6, -1.0)
    } else if (type === 'works') {
      for (let k = 0; k < 3; k++) { const x = -w / 2 + 2 + k * ((w - 4) / 2); box(x, -d + 1.6, 2.0, 1.4, 0, 1.5, ['5f7f6a', '6a7f8f', '8f8a5a'][k]); box(x, -d + 1.6, 0.5, 0.5, 1.5, 2.3, '4a4d52', false) }
      box(0, -d / 2, w - 4, 0.8, 0, 0.8, '3a3d42'); for (let x = -w / 2 + 2.6; x < w / 2 - 2.4; x += 1.5) box(x, -d / 2, 0.7, 0.6, 0.8, 1.25, 'c9a878', false)
      for (const [x, z] of [[-w / 2 + 0.8, -1.6], [w / 2 - 0.8, -1.6], [w / 2 - 0.8, -2.6]]) { box(x, z, 1.0, 1.0, 0, 0.9, 'b08a5a'); box(x, z, 0.9, 0.9, 0.9, 1.7, 'c49a66', false) }
    } else if (type === 'class') {
      box(0, -d + 0.05, Math.min(5, w - 2), 0.1, 1.0, 2.3, '2f5a45', false); box(0, -d + 1.5, 1.6, 0.7, 0, 0.8, '8a6a4a')
      for (let x = -w / 2 + 1.4; x <= w / 2 - 1.4; x += 1.7) for (let z = -1.8; z > -d + 3.2; z -= 1.5) if (Math.abs(x) > 0.9) { box(x, z, 0.8, 0.5, 0, 0.7, 'c9a878'); box(x, z + 0.5, 0.4, 0.4, 0, 0.42, '5a7fa8', false) }
    } else {
      // 辦公室、診所、銀行、美容、大廳
      chairRow(-w / 2 + 0.5, -1.6, Math.min(5, Math.floor((d - 4) / 0.75)))
      if (!staff.length) { box(0, -d + 2.3, 3.0, 0.8, 0, 1.05, 'd8d2c6'); for (let x = -w / 2 + 2.2; x <= w / 2 - 1.2; x += 2.2) if (Math.abs(x) > 1) { box(x, -d / 2, 1.4, 0.7, 0, 0.75, 'c9c2b4'); box(x, -d / 2 - 0.2, 0.5, 0.08, 0.75, 1.15, '1a1a1f', false) } }
      plant(w / 2 - 0.6, -1.0); plant(w / 2 - 0.6, -d + 0.7)
    }
    const mesh = g.mesh(propMat); mesh.castShadow = mesh.receiveShadow = true; scene.add(mesh)
    const lamp = new T.PointLight(0xfff1d6, 14, 40, 1.4); lamp.position.set(IO[0], H(IO[0], IO[1]) + 3.4, IO[1] - d / 2); scene.add(lamp)
    const pad = R + 0.05
    inside = {
      door, mesh, lamp, people, name: buildingName(door), back: { x: hero.x, z: hero.z, yaw, pitch, zoom },
      ok(x, z) {
        const rx = x - IO[0], rz = z - IO[1]
        if (rx < -w / 2 + pad || rx > w / 2 - pad || rz < -d + pad || rz > 0.9) return false
        for (const [x0, z0, x1, z1] of solids) if (rx > x0 - pad && rx < x1 + pad && rz > z0 - pad && rz < z1 + pad) return false
        for (const p of people) if (Math.hypot(p.x - x, p.z - z) < 0.75) return false
        return true
      },
    }
    hero.x = IO[0]; hero.z = IO[1] - 0.9; hero.dir = 3; yaw = 0; pitch = 0.8; zoom = ZOOM[0]
    $('mini').style.visibility = 'hidden'
    if (b.note) toast(b.note)
    $('place').querySelector('b').textContent = inside.name; $('road').textContent = '室內 · 走回門口按 E 離開'
    keys.clear()
  }
  function leaveBuilding() {
    if (!inside) return
    if (talking) endTalk()
    const it = inside, d = it.door
    scene.remove(it.mesh, it.lamp); it.mesh.geometry.dispose(); it.lamp.dispose()
    for (const p of it.people) { scene.remove(p.group); p.sprite.material.map.dispose(); p.sprite.material.dispose(); const i = tinted.indexOf(p.sprite.material); if (i >= 0) tinted.splice(i, 1) }
    inside = null
    // 回到門口外側；被東西擋住就退回進門前站的位置
    let px = it.back.x, pz = it.back.z
    for (const out of [1.4, 2, 2.8]) if (stand(d.x + d.nx * out, d.z + d.nz * out)) { px = d.x + d.nx * out; pz = d.z + d.nz * out; break }
    hero.x = px; hero.z = pz; yaw = it.back.yaw; pitch = it.back.pitch; zoom = it.back.zoom
    $('mini').style.visibility = ''; $('place').querySelector('b').textContent = '頭份市區'; roadTimer = 0; keys.clear()
  }
  let doorNow = null, exitNow = false

  const tagList = []
  let pitchLift = 0
  let nearest = null, roadTimer = 0, last = performance.now(), camDist = 60
  const aim = new T.Vector3()
  function currentRoad() {
    let best = 26, name = ''
    for (const r of W.roads) {
      if (!r.name) continue
      for (let i = 1; i < r.pts.length; i++) {
        const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz
        const t = l2 ? Math.max(0, Math.min(1, ((hero.x - ax) * dx + (hero.z - az) * dz) / l2)) : 0
        const d = Math.hypot(hero.x - ax - dx * t, hero.z - az - dz * t)
        if (d < best) { best = d; name = r.name }
      }
    }
    let near = null, nd = 22
    for (const a of W.addrs) { const d = Math.abs(a[0] - hero.x) + Math.abs(a[1] - hero.z); if (d < nd) { nd = d; near = a } }
    $('road').textContent = (name || '巷弄間') + (near ? ' · 近 ' + near[2] : '')
  }
  function faceDir(angle) {
    const fx = Math.sin(angle), fz = Math.cos(angle)
    const sx = fx * Math.cos(yaw) - fz * Math.sin(yaw), toCam = fx * Math.sin(yaw) + fz * Math.cos(yaw)
    return Math.abs(sx) > Math.abs(toCam) ? (sx < 0 ? 1 : 2) : (toCam > 0 ? 0 : 3)
  }
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now
    let moving = false
    if (!locked()) {
      const key = (a, b) => Number(keys.has(a) || keys.has(b))
      const u = key('d', 'arrowright') - key('a', 'arrowleft') + stick[0], b = key('s', 'arrowdown') - key('w', 'arrowup') + stick[1]
      if (u || b) {
        const f = dt * (keys.has('shift') ? 9 : 5) / Math.max(1, Math.hypot(u, b))
        const dx = (u * Math.cos(yaw) + b * Math.sin(yaw)) * f, dz = (b * Math.cos(yaw) - u * Math.sin(yaw)) * f
        const ox = hero.x, oz = hero.z
        // 分成小步前進，撞牆時沿牆面滑動
        const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.15))
        for (let i = 0; i < steps; i++) {
          if (stand(hero.x + dx / steps, hero.z + dz / steps)) { hero.x += dx / steps; hero.z += dz / steps }
          else if (stand(hero.x + dx / steps, hero.z)) hero.x += dx / steps
          else if (stand(hero.x, hero.z + dz / steps)) hero.z += dz / steps
        }
        const dist = Math.hypot(hero.x - ox, hero.z - oz)
        moving = dist > 0.001
        hero.phase += dist * 2.6
        hero.dir = Math.abs(u) > Math.abs(b) ? (u < 0 ? 1 : 2) : (b > 0 ? 0 : 3)
      }
    }
    if (!moving) hero.phase = 0
    const step = moving ? [1, 0, 2, 0][Math.floor(hero.phase) % 4] : 0
    if (hero.sprite) {
      hero.sprite.userData.setFrame(hero.dir, step)
      hero.ghost.material.map.offset.copy(hero.sprite.material.map.offset)
      const hop = moving ? 0.06 * Math.abs(Math.sin(hero.phase * Math.PI)) : 0
      hero.sprite.position.y = hero.ghost.position.y = hop
    }
    hero.sideY = (hero.sideY || 0) + (sideY(hero.x, hero.z) - (hero.sideY || 0)) * Math.min(1, dt * 18)   // 上下人行道有一點緩衝
    hero.group.position.set(hero.x, hero.sideY, hero.z)
    if (hero.tag) { const k = 0.8 * Math.max(1, camDist / 34); hero.tag.scale.set(hero.tag.userData.aspect * k, k, 1); hero.tag.visible = started && !talking }

    // 最近可對話的 NPC
    nearest = null
    let bestD = 3.4
    for (const n of npcs) {
      const d = Math.hypot(n.x - hero.x, n.z - hero.z)
      if (d < 260 && !n.group) spawnNpc(n); else if (d > 330 && n.group && talking !== n) despawnNpc(n)
      if (!n.group) { if (n.shop && d > 190) dropShop(n); continue }
      const close = d < 34 && talking !== n && (!n.open || (cam.position.x - n.x) * n.open.nx + (cam.position.z - n.z) * n.open.nz > 0)   // 名牌只給近處、而且看得到店口的店
      if (close) tagList.push(n), n.tagD = d
      if (close && !n.tag) makeTag(n)
      if (n.tag) n.tag.visible = close
      if (n.sign) { if (d < 130 && !n.shop) makeShop(n); else if (d > 190 && n.shop) dropShop(n) }
      if (close) { n.tag.material.opacity = Math.min(1, (34 - d) / 8); const k = d < 3.4 ? 1.25 : 1; n.tag.scale.set(n.tag.userData.aspect * 0.95 * k, 0.95 * k, 1); n.tag.position.y = CHAR_H + 0.35 + (d < 3.4 ? 0.12 * Math.sin(now / 180) : 0) }
      n.sprite.userData.setFrame(faceDir(n.faceNow), 0)
      if (d < bestD && (!n.open || (hero.x - n.x) * n.open.nx + (hero.z - n.z) * n.open.nz > 0.9)) { bestD = d; nearest = n }   // 店裡的店員要從店口這一側才講得到話
    }
    // 同時最多顯示 6 塊名牌，免得整條街疊在一起
    if (tagList.length > 6) { tagList.sort((a, b) => a.tagD - b.tagD); for (let i = 6; i < tagList.length; i++) tagList[i].tag.visible = false }
    tagList.length = 0
    // 室內：店員就是可對話的對象；走回門口可以離開
    doorNow = null; exitNow = false
    if (inside) {
      for (const p of inside.people) { const d = Math.hypot(p.x - hero.x, p.z - hero.z); p.sprite.userData.setFrame(faceDir(p.faceNow), 0); if (d < 3.0 && (!nearest || d < Math.hypot(nearest.x - hero.x, nearest.z - hero.z))) nearest = p }
      exitNow = hero.z - IO[1] > -1.5
    } else if (started) doorNow = doorNearHero()
    for (const s of postLabels) s.visible = Math.hypot(s.position.x - hero.x, s.position.z - hero.z) < 60
    tickSignals(now)
    for (const s of landmarks) s.visible = Math.hypot(s.position.x - hero.x, s.position.z - hero.z) < 260
    const pr = $('prompt')
    const talkFirst = nearest && !(exitNow && !nearest) && !(doorNow && doorNow.dist + 2.2 < Math.hypot(nearest.x - hero.x, nearest.z - hero.z))
    if (!started || talking || modalOpen) pr.hidden = true
    else if (talkFirst) { pr.hidden = false; pr.innerHTML = `${KEY_HINT} 和 <b>${esc(nearest.name)}</b> 說話` }
    else if (exitNow) { pr.hidden = false; pr.innerHTML = `${KEY_HINT} 離開 <b>${esc(inside.name)}</b>` }
    else if (doorNow) { pr.hidden = false; pr.innerHTML = `${KEY_HINT} 進入 <b>${esc(buildingName(doorNow.door))}</b>` }
    else pr.hidden = true

    // 鏡頭：斜俯視跟隨；對話時拉近，角色設定畫面時緩慢環繞
    if (!started) yaw += dt * 0.08
    const target = !started ? 70 : talking ? 16 : 34 * zoom
    camDist += (target - camDist) * Math.min(1, dt * 5)
    const gy = H(hero.x, hero.z)
    if (talking) aim.set((hero.x + talking.x) / 2, gy - 1.4, (hero.z + talking.z) / 2)   // 鏡頭瞄低一點，讓兩人落在對話框上方
    else aim.set(hero.x, gy + 1.3, hero.z)
    // 主角被樓擋住時，鏡頭自動抬高到剛好越過那棟樓
    let need = 0
    if (started && !talking && !inside) {
      const reach = Math.min(60, camDist * Math.cos(pitch))
      for (let s = 2.5; s < reach; s += 2.5) { const t = topAt(hero.x + Math.sin(yaw) * s, hero.z + Math.cos(yaw) * s); if (t > 2) need = Math.max(need, Math.atan2(t + 2.4, s) + 0.04) }
    }
    const lift = Math.max(0, Math.min(1.2, need) - pitch)
    pitchLift += (lift - pitchLift) * Math.min(1, dt * (lift > pitchLift ? 6 : 2.5))
    const pe = pitch + pitchLift
    cam.position.set(Math.sin(yaw) * Math.cos(pe), Math.sin(pe), Math.cos(yaw) * Math.cos(pe)).multiplyScalar(camDist).add(aim)
    cam.lookAt(aim)
    cam.updateMatrixWorld()
    if (clock.mode === 'real') clock.hour = realHour(); else if (clock.mode === 'flow') clock.hour = (clock.hour + dt * 24 / DAY_SECONDS) % 24
    applyTime(false)
    sun.position.set(hero.x + sunDir.x * 220, gy + sunDir.y * 220, hero.z + sunDir.z * 220); sun.target.position.set(hero.x, gy, hero.z)
    lantern.position.set(hero.x, gy + 3.2, hero.z)

    renderer.render(scene, cam)
    if (started) {
      drawMini(); tickGuide()
      if ((roadTimer -= dt) <= 0) { roadTimer = 0.3; if (!inside) tickStamps(); if (!inside) currentRoad(); for (const g of treeTiles.values()) g.visible = Math.hypot(g.userData.c[0] - hero.x, g.userData.c[1] - hero.z) < 820 }
    } else drawAvatarView(dt)
    requestAnimationFrame(frame)
  }

  dressHero(); applyTime(true); refreshMoney(); showAvatar()
  requestAnimationFrame(frame)
  // 供除錯與自動檢查使用
  $('aEnter').disabled = false; $('aEnter').textContent = '進入頭份 ▶'
  window.__toufen = { setGuide, coach,  hero, npcs, startTalk, endTalk, stand, enter, enterBuilding, leaveBuilding, doorNearHero, get inside() { return inside }, view(y, p, z) { yaw = y; pitch = p; zoom = z }, get state() { return { started, talking: talking && talking.id, money: save.money, bag: save.bag } } }
})()
