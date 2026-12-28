// 程序化像素素材：建物外牆、店面、屋頂、鐵皮、樹木。全部在瀏覽器裡用 canvas 畫出來，不需要外部圖檔。
// 外牆一格 64 像素 = 寬 4 m × 高 3.3 m（一層樓）。底色接近白色，實際顏色由建物的頂點色相乘。
window.Art = (() => {
  const lcg = seed => { let s = seed >>> 0 || 1; return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296 }
  const make = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')] }
  const px = (c, x, y, w, h, color) => { c.fillStyle = color; c.fillRect(x, y, w, h) }

  // ---------- 外牆：0 磁磚、1 洗石子、2 二丁掛磚 ----------
  // cols = 8 時每一欄固定一種窗型（0 單窗、1 雙窗、2 陽台落地窗、3 窗加冷氣、4 鐵窗、5 橫長窗、6 高處小窗、7 無窗），
  // 讓每棟建物可以挑自己的窗型、每個開間對齊牆面。材質另有 3 粉刷、4 玻璃帷幕、5 鐵皮浪板。
  function walls(style, cols = 4) {
    const TW = cols * 64
    const r = lcg(101 + style * 37 + cols), [map, c] = make(TW, 256), [glow, g] = make(TW, 256)
    px(g, 0, 0, TW, 256, '#000')
    if (style === 0) {
      px(c, 0, 0, TW, 256, '#f6f3ec')
      for (let i = 0; i < TW; i += 4) px(c, i, 0, 1, 256, '#e9e4d9')
      for (let i = 0; i < 256; i += 4) px(c, 0, i, TW, 1, '#e3ded2')
    } else if (style === 1) {
      px(c, 0, 0, TW, 256, '#f1ede4')
      for (let i = 0; i < 20 * TW; i++) px(c, Math.floor(r() * TW), Math.floor(r() * 256), 1, 1, ['#e2dccf', '#faf7f0', '#d9d2c4', '#ebe6da'][Math.floor(r() * 4)])
    } else if (style === 3) {
      px(c, 0, 0, TW, 256, '#f3f0e9')
      for (let i = 0; i < TW * 6; i++) px(c, Math.floor(r() * TW), Math.floor(r() * 256), 1, 2 + Math.floor(r() * 5), r() < 0.5 ? '#ebe7de' : '#f8f6f1')
    } else if (style === 4) {
      px(c, 0, 0, TW, 256, '#dfe6ea')
    } else if (style === 5) {
      px(c, 0, 0, TW, 256, '#eef0f0')
      for (let x = 0; x < TW; x += 4) { px(c, x, 0, 1, 256, '#c9cdd0'); px(c, x + 1, 0, 1, 256, '#ffffff'); px(c, x + 3, 0, 1, 256, '#dfe2e4') }
      for (let i = 0; i < TW; i++) px(c, Math.floor(r() * TW), Math.floor(r() * 256), 1, 6 + Math.floor(r() * 18), '#b98a6a20')
    } else {
      px(c, 0, 0, TW, 256, '#efe4d8')
      for (let y = 0; y < 256; y += 4) {
        px(c, 0, y + 3, TW, 1, '#d6c9b8')
        for (let x = (y / 4) % 2 ? 4 : 0; x < TW; x += 8) { px(c, x, y, 1, 3, '#d6c9b8'); if (r() < 0.18) px(c, x + 1, y, 7, 3, r() < 0.5 ? '#e6d8c8' : '#f6ece0') }
      }
    }
    const frame = ['#7d848e', '#9aa0a8', '#6f5c4a', '#8a8f96', '#5f6b76', '#7d848e'][style], frameLight = ['#aab0b8', '#c3c7cc', '#94806a', '#b4b9bf', '#8fa0ad', '#aab0b8'][style]
    const LIT = ['#ffd98a', '#fff0c0', '#ffc070', '#ffe2a8', '#a8d0ff']
    for (let fy = 0; fy < 4; fy++) for (let fx = 0; fx < cols; fx++) {
      const X = fx * 64, Y = fy * 64, kind = cols === 8 ? fx : Math.floor(r() * 5)
      // 樓板線
      if (style !== 5) { px(c, X, Y + 60, 64, 2, '#d5cfc3'); px(c, X, Y + 62, 64, 1, '#b7b1a5'); px(c, X, Y + 63, 64, 1, '#e9e5dc') }
      const win = (wx, wy, ww, wh, door) => {
        const x = X + wx, y = Y + wy, lit = r() < 0.6, curtain = r() < 0.35
        px(c, x - 1, y - 1, ww + 2, wh + 2, frame)
        for (let i = 0; i < wh; i++) px(c, x, y + i, ww, 1, i < wh * 0.45 ? '#4d6c88' : i < wh * 0.75 ? '#5f829d' : '#7397b0')
        // 玻璃反光
        for (let i = 0; i < 5; i++) { px(c, x + 3 + i, y + 6 - i, 2, 1, '#a9c8dc'); px(c, x + ww - 9 + i, y + 9 - i, 1, 1, '#93b6cc') }
        if (curtain) { const cc = ['#d9c7a6', '#c9d6c2', '#e6cfd0', '#d0d0d8'][Math.floor(r() * 4)]; px(c, x, y, Math.floor(ww * 0.38), wh, cc); for (let i = 2; i < ww * 0.38; i += 3) px(c, x + i, y, 1, wh, '#00000018') }
        px(c, x + Math.floor(ww / 2), y, 1, wh, frameLight)
        if (!door) px(c, x, y + Math.floor(wh * 0.38), ww, 1, frameLight)
        // 窗台與窗下水痕
        if (!door) { px(c, x - 2, y + wh + 1, ww + 4, 2, '#ecebe6'); px(c, x - 2, y + wh + 3, ww + 4, 1, '#b3ada1') }
        for (let i = 0; i < 3; i++) if (r() < 0.6) px(c, x + 2 + Math.floor(r() * (ww - 4)), y + wh + 4, 1, 3 + Math.floor(r() * 7), '#0000000f')
        if (lit) { px(g, x, y, ww, wh, LIT[Math.floor(r() * LIT.length)]); if (curtain) px(g, x, y, Math.floor(ww * 0.38), wh, '#b98a4a') ; px(g, x + Math.floor(ww / 2), y, 1, wh, '#40301a') }
      }
      if (style === 4 && kind < 7) {
        // 玻璃帷幕：整格都是玻璃，只留細窗框
        win(2, 3, 29, 54); win(33, 3, 29, 54)
        continue
      }
      if (style === 5) {
        // 鐵皮廠房：多半沒有窗，偶爾有高處採光窗或捲門上方的通風口
        if (kind === 6 || kind === 5) win(18, 8, 28, 12)
        continue
      }
      if (kind === 5) win(5, 13, 54, 28)
      if (kind === 6) win(22, 9, 20, 13)
      if (kind === 7 && r() < 0.5) { px(c, X + 40 + Math.floor(r() * 12), Y, 2, 64, '#d2cdc2'); px(c, X + 30, Y + 20, 6, 5, '#c9c4b8') }
      if (kind === 0) win(14, 14, 36, 26)
      if (kind === 1) { win(7, 14, 21, 27); win(36, 14, 21, 27) }
      if (kind === 2) {
        win(8, 10, 22, 38, true); win(40, 16, 15, 20)
        // 陽台欄杆、盆栽、曬衣
        px(c, X + 3, Y + 38, 58, 2, '#8f959d'); px(c, X + 3, Y + 57, 58, 2, '#8f959d')
        for (let i = 4; i < 61; i += 3) px(c, X + i, Y + 40, 1, 17, '#a9afb6')
        for (let i = 0; i < 2; i++) { const bx = X + 6 + Math.floor(r() * 46); px(c, bx, Y + 33, 6, 5, '#4f8f4a'); px(c, bx + 1, Y + 31, 3, 3, '#6fb060'); px(c, bx + 1, Y + 36, 4, 2, '#b06a48') }
        if (r() < 0.6) for (let i = 0; i < 3; i++) px(c, X + 34 + i * 8, Y + 6, 6, 8, ['#e8eef4', '#d98a8a', '#8ab0d9', '#e6d08a'][Math.floor(r() * 4)])
      }
      if (kind === 3) {
        win(8, 14, 30, 25)
        // 冷氣室外機與滴水痕
        px(c, X + 43, Y + 33, 16, 12, '#dcdcda'); px(c, X + 43, Y + 33, 16, 1, '#f4f4f2'); px(c, X + 43, Y + 44, 16, 1, '#a9a9a6')
        for (let i = 0; i < 4; i++) px(c, X + 45, Y + 35 + i * 2, 12, 1, '#b4b6b8')
        px(c, X + 44, Y + 45, 2, 4, '#8c8f93'); px(c, X + 56, Y + 45, 2, 4, '#8c8f93'); px(c, X + 50, Y + 46, 1, 12, '#00000012')
      }
      if (kind === 4) {
        win(14, 13, 36, 28)
        // 鐵窗
        px(c, X + 11, Y + 10, 42, 1, '#c3c8cf'); px(c, X + 11, Y + 44, 42, 2, '#c3c8cf')
        for (let i = 11; i < 54; i += 4) px(c, X + i, Y + 10, 1, 35, '#c3c8cf')
        for (let i = 16; i < 44; i += 9) px(c, X + 11, Y + i, 42, 1, '#b3b8bf')
        for (let i = 0; i < 3; i++) { const bx = X + 14 + i * 12 + Math.floor(r() * 4); px(c, bx, Y + 39, 5, 4, '#5a9a52'); px(c, bx + 1, Y + 37, 2, 2, '#7cc068') }
      }
      if (r() < 0.28) { px(c, X + 1, Y, 2, 64, '#d2cdc2'); px(c, X + 3, Y, 1, 64, '#00000014'); px(c, X, Y + 30, 4, 2, '#b9b4a8') }
    }
    return { map, glow }
  }

  // ---------- 店面：四種門面輪流出現，上方是遮雨棚 ----------
  function shops() {
    const r = lcg(977), [map, c] = make(256, 64), [glow, g] = make(256, 64)
    px(g, 0, 0, 256, 64, '#000')
    for (let b = 0; b < 4; b++) {
      const X = b * 64
      px(c, X, 0, 64, 64, '#f4f1ea')
      for (let i = 0; i < 64; i += 8) { px(c, X + i, 0, 4, 11, '#ffffff'); px(c, X + i + 4, 0, 4, 11, '#d0d0d0') }
      for (let i = 0; i < 64; i += 8) { px(c, X + i + 1, 11, 6, 1, '#f0f0f0'); px(c, X + i + 2, 12, 4, 1, '#e6e6e6'); px(c, X + i + 3, 13, 2, 1, '#dcdcdc') }
      px(c, X, 14, 64, 2, '#00000038')
      px(c, X, 14, 4, 50, '#e6e2da'); px(c, X + 60, 14, 4, 50, '#e6e2da'); px(c, X + 3, 14, 1, 50, '#bdb7ab'); px(c, X + 60, 14, 1, 50, '#bdb7ab')
      if (b === 0) {
        // 玻璃門
        px(c, X + 6, 17, 52, 47, '#c9c9c9'); px(c, X + 8, 19, 23, 45, '#2a333f'); px(c, X + 33, 19, 23, 45, '#2a333f')
        for (let i = 0; i < 7; i++) { px(c, X + 11 + i, 30 - i, 2, 1, '#56687a'); px(c, X + 37 + i, 34 - i, 2, 1, '#4a5c6e') }
        px(c, X + 29, 40, 1, 8, '#ececec'); px(c, X + 34, 40, 1, 8, '#ececec'); px(c, X + 38, 22, 10, 5, '#d9534f'); px(c, X + 40, 24, 6, 1, '#fff')
        px(g, X + 8, 19, 23, 45, '#ffdc9a'); px(g, X + 33, 19, 23, 45, '#ffdc9a')
      } else if (b === 1) {
        // 鐵捲門
        for (let y = 17; y < 62; y += 3) { px(c, X + 6, y, 52, 2, '#bcbfc3'); px(c, X + 6, y + 2, 52, 1, '#9da0a5') }
        px(c, X + 6, 61, 52, 3, '#8a8d92'); px(c, X + 29, 56, 6, 2, '#6e7176')
        for (let i = 0; i < 26; i++) px(c, X + 8 + Math.floor(r() * 48), 18 + Math.floor(r() * 42), 1, 1, '#a88a6a')
      } else if (b === 2) {
        // 開放式攤位
        px(c, X + 6, 17, 52, 47, '#3a322c'); px(c, X + 6, 17, 52, 3, '#2a2420')
        for (let s = 0; s < 2; s++) { px(c, X + 8, 26 + s * 9, 48, 1, '#8a6a48'); for (let i = 0; i < 11; i++) px(c, X + 9 + i * 4, 22 + s * 9, 3, 4, ['#d9534f', '#e0a030', '#39a36b', '#3b7dd8', '#f0f0ea', '#e86a9a'][Math.floor(r() * 6)]) }
        px(c, X + 6, 44, 52, 20, '#b88f5e'); px(c, X + 6, 44, 52, 2, '#d8b488'); for (let i = 8; i < 58; i += 6) px(c, X + i, 47, 1, 17, '#9a744a')
        px(c, X + 14, 20, 5, 6, '#d9382f'); px(c, X + 15, 19, 3, 1, '#e8c84a'); px(c, X + 44, 20, 5, 6, '#d9382f'); px(c, X + 45, 19, 3, 1, '#e8c84a')
        px(g, X + 6, 20, 52, 24, '#ffca7a'); px(g, X + 14, 20, 5, 6, '#ff6a50'); px(g, X + 44, 20, 5, 6, '#ff6a50')
      } else {
        // 展示櫥窗
        px(c, X + 6, 17, 52, 30, '#c9c9c9'); px(c, X + 8, 19, 48, 26, '#34404c')
        for (let i = 0; i < 4; i++) { const cx = X + 12 + i * 11; px(c, cx, 30, 6, 14, ['#e8d8c0', '#d9a0a8', '#a0c0d9', '#d9d0a0'][i]); px(c, cx + 1, 26, 4, 4, '#e9c8a8') }
        for (let i = 0; i < 6; i++) px(c, X + 10 + i, 26 - i, 2, 1, '#6a7c8e')
        for (let y = 47; y < 64; y += 4) for (let x = 6; x < 58; x += 4) px(c, X + x, y, 3, 3, (x + y) % 8 ? '#dcd8d0' : '#cfcac0')
        px(g, X + 8, 19, 48, 26, '#ffe6b0')
      }
    }
    return { map, glow }
  }

  function roof() {
    const r = lcg(55), [map, c] = make(64, 64)
    px(c, 0, 0, 64, 64, '#f2efe8')
    for (let i = 0; i < 700; i++) px(c, Math.floor(r() * 64), Math.floor(r() * 64), 1 + Math.floor(r() * 2), 1, ['#ebe8e0', '#f8f6f1', '#e6e2d9', '#efece5'][Math.floor(r() * 4)])
    for (let i = 0; i < 5; i++) { let x = Math.floor(r() * 64), y = Math.floor(r() * 64); for (let k = 0; k < 14; k++) { px(c, x & 63, y & 63, 1, 1, '#d8d3c9'); x += r() < 0.5 ? 1 : 0; y += r() < 0.7 ? 1 : -1 } }
    for (let i = 0; i < 3; i++) px(c, Math.floor(r() * 52), Math.floor(r() * 52), 6 + Math.floor(r() * 8), 5 + Math.floor(r() * 6), '#0000000c')
    return map
  }

  function tin() {
    const r = lcg(71), [map, c] = make(32, 32)
    for (let x = 0; x < 32; x++) px(c, x, 0, 1, 32, ['#ffffff', '#e6e6e6', '#c4c4c4', '#dedede'][x % 4])
    px(c, 0, 15, 32, 1, '#b0b0b0')
    for (let i = 0; i < 22; i++) px(c, Math.floor(r() * 32), Math.floor(r() * 32), 1, 1 + Math.floor(r() * 3), '#b08a6a')
    return map
  }

  // ---------- 樹木：葉叢一團一團疊起來，左上受光、右下背光 ----------
  const TREE_W = 48, TREE_H = 64
  function tree(kind, seed) {
    const r = lcg(seed), g = Array.from({ length: TREE_H }, () => Array(TREE_W).fill(null))
    const set = (x, y, col) => { x = Math.round(x); y = Math.round(y); if (x >= 1 && x < TREE_W - 1 && y >= 1 && y < TREE_H - 1) g[y][x] = col }
    const PAL = {
      banyan: ['#1f4a2c', '#2f6b3a', '#44893f', '#6aac4e', '#93cc62'],
      camphor: ['#2a5a2e', '#3f7d3c', '#56a04a', '#7cc25e', '#a8dc78'],
      bloom: ['#8a3a66', '#c05488', '#e07aa6', '#f4a6c4', '#fdd3e2'],
      palm: ['#1f5236', '#2f7448', '#44955a', '#6cb56e', '#9ad488'],
      conifer: ['#17402e', '#215a3c', '#2f7448', '#488f58', '#6fae6c'],
      bush: ['#2c5e2a', '#3f8038', '#58a348', '#84c460', '#b0de7c'],
    }[kind]
    const bark = ['#4a3426', '#6b4c34', '#8a6644']
    const trunk = (x, top, bottom, w0, w1) => {
      for (let y = top; y <= bottom; y++) {
        const t = (y - top) / (bottom - top), w = w0 + (w1 - w0) * t, cx = x + Math.sin(y * 0.35) * 0.5
        for (let i = -w / 2; i < w / 2; i++) set(cx + i, y, i < -w / 4 ? bark[2] : i > w / 5 ? bark[0] : bark[1])
      }
    }
    // 葉叢：用抖動讓明暗交界帶有像素顆粒
    const clump = (cx, cy, rad, bias = 0) => {
      for (let y = -rad; y <= rad; y++) for (let x = -rad; x <= rad; x++) {
        const d = Math.hypot(x, y * 1.15)
        if (d > rad + (r() - 0.5) * 1.4) continue
        const light = (-x - y * 1.2) / (rad * 2.2) + 0.5 + bias + ((Math.round(cx + x) + Math.round(cy + y)) % 2 ? 0.07 : -0.07)
        set(cx + x, cy + y, PAL[Math.max(0, Math.min(4, Math.floor(light * 4.6)))])
      }
    }
    const canopy = (cx, cy, rx, ry, n, rad) => {
      const pts = []
      for (let i = 0; i < n; i++) { const a = r() * Math.PI * 2, d = Math.sqrt(r()); pts.push([cx + Math.cos(a) * d * rx, cy + Math.sin(a) * d * ry]) }
      pts.sort((a, b) => (b[0] + b[1]) - (a[0] + a[1]))   // 右下（暗）先畫，左上（亮）蓋在上面
      for (const [x, y] of pts) clump(x, y, rad[0] + r() * (rad[1] - rad[0]), ((cx - x) / rx + (cy - y) / ry) * 0.12)
      // 葉隙與亮點
      for (let i = 0; i < n * 3; i++) { const a = r() * 6.28, d = Math.sqrt(r()) * 0.9, x = Math.round(cx + Math.cos(a) * d * rx), y = Math.round(cy + Math.sin(a) * d * ry); if (g[y] && g[y][x]) g[y][x] = r() < 0.5 ? PAL[0] : PAL[4] }
    }
    if (kind === 'banyan') {
      trunk(24, 30, 61, 5, 9); trunk(19, 34, 46, 2, 2); trunk(30, 33, 44, 2, 2)
      for (const x of [12, 16, 33, 37]) for (let y = 34; y < 46 + r() * 12; y++) set(x + Math.sin(y) * 0.4, y, bark[1])   // 氣根
      for (let i = -5; i <= 5; i++) set(24 + i, 61 - Math.abs(i) * 0.25, bark[1])
      canopy(24, 20, 19, 12, 26, [5, 8])
    } else if (kind === 'camphor') {
      trunk(24, 34, 61, 3, 6); trunk(20, 30, 40, 2, 2); trunk(28, 29, 38, 2, 2)
      canopy(24, 20, 14, 15, 22, [4, 7])
    } else if (kind === 'bloom') {
      trunk(24, 36, 61, 3, 5); trunk(19, 30, 40, 1.5, 2); trunk(30, 29, 40, 1.5, 2)
      canopy(24, 24, 15, 12, 20, [3, 6])
      for (let i = 0; i < 9; i++) set(8 + r() * 32, 50 + r() * 11, PAL[3])   // 落花
    } else if (kind === 'palm') {
      trunk(24, 16, 61, 3, 4)
      for (let y = 20; y < 60; y += 4) for (let i = -2; i < 2; i++) set(24 + i + Math.sin(y * 0.35) * 0.5, y, bark[0])
      for (let k = 0; k < 9; k++) {
        const a = -Math.PI * 0.95 + (k / 8) * Math.PI * 0.9 + (r() - 0.5) * 0.15, len = 15 + r() * 4
        for (let t = 0; t < len; t++) {
          const x = 24 + Math.cos(a) * t, y = 15 + Math.sin(a) * t + (t * t) / 26
          const tone = PAL[Math.max(0, Math.min(4, 3 - Math.floor((k / 8) * 3) + (t % 2)))]
          set(x, y, tone); set(x, y + 1, tone)
          if (t > 2) { const lf = Math.min(5, (len - t) * 0.6 + 1); for (let j = 1; j < lf; j++) set(x + (Math.cos(a) > 0 ? -0.4 : 0.4) * j, y + 1 + j, PAL[Math.max(0, 2 - (j > 2 ? 1 : 0))]) }
        }
      }
      for (let i = -2; i <= 2; i++) set(24 + i, 17 + Math.abs(i) * 0.5, '#8a6a3a')
    } else if (kind === 'conifer') {
      trunk(24, 48, 61, 3, 4)
      for (let tier = 0; tier < 7; tier++) {
        const y0 = 6 + tier * 6.5, half = 3 + tier * 2.3
        for (let y = 0; y < 9; y++) for (let x = -half * (y / 8) - 1; x <= half * (y / 8) + 1; x++) {
          if (r() < 0.06) continue
          const light = (-x / (half + 1)) * 0.45 + 0.5 - y * 0.035 + ((Math.round(x) + y) % 2 ? 0.06 : -0.06)
          set(24 + x, y0 + y, PAL[Math.max(0, Math.min(4, Math.floor(light * 4.6)))])
        }
      }
    } else {
      canopy(24, 50, 17, 8, 16, [4, 6])
      for (let i = 0; i < 7; i++) set(10 + r() * 28, 44 + r() * 10, ['#f4e06a', '#f0a0b8', '#ffffff'][Math.floor(r() * 3)])
    }
    const [c, ctx] = make(TREE_W, TREE_H), edge = kind === 'bloom' ? '#4a2038' : '#12301f'
    for (let y = 0; y < TREE_H; y++) for (let x = 0; x < TREE_W; x++) {
      let col = g[y][x]
      if (!col && ((g[y - 1] && g[y - 1][x]) || (g[y + 1] && g[y + 1][x]) || g[y][x - 1] || g[y][x + 1])) col = edge
      if (col) px(ctx, x, y, 1, 1, col)
    }
    return c
  }
  // 種類、公尺高度、樹影半徑、出現權重；每種各畫兩棵不同長相
  const TREES = [['banyan', 9.5, 4.4, 3], ['camphor', 8.5, 3.4, 4], ['bloom', 7, 3, 2], ['palm', 10.5, 1.8, 2], ['conifer', 11, 2.2, 1], ['bush', 6, 2.8, 3]]
  function trees() {
    const out = []
    TREES.forEach(([kind, h, shade, weight], i) => { for (let v = 0; v < 2; v++) { const canvas = tree(kind, 300 + i * 17 + v * 101); for (let k = 0; k < weight; k++) out.push({ kind, canvas, h, w: h * TREE_W / TREE_H, shade }) } })
    return out
  }

  // ---------- 店面：依行業畫出不同的門面（128×112 像素，對應寬 3.4 m × 高 3 m）----------
  // C：main 主色、light 淺底、accent 點綴、s1~s3 超商橫條
  function front(kind, C, seed) {
    const r = lcg(seed), [cv, c] = make(128, 112), P = (x, y, w, h, col) => px(c, x, y, w, h, col)
    const pickC = a => a[Math.floor(r() * a.length)]
    const GOODS = ['#d9534f', '#e0a030', '#39a36b', '#3b7dd8', '#f0f0ea', '#e86a9a', '#8a5bc4', '#2f9aa8']
    const glass = (x, y, w, h, tint = '#2f3a47') => { P(x, y, w, h, '#c9ccd0'); P(x + 1, y + 1, w - 2, h - 2, tint); if (w > 12 && h > 12) for (let i = 0; i < 6; i++) P(x + 3 + i, y + 9 - i, 2, 1, '#ffffff30') }
    const door = (x, w, tint = '#2a333f') => { glass(x, 22, w, 84, tint); P(x + w / 2 - 1, 22, 2, 84, '#c9ccd0'); P(x + w / 2 - 4, 62, 2, 8, '#eeeeee'); P(x + w / 2 + 2, 62, 2, 8, '#eeeeee') }
    const shelves = (x, y, w, h, rows, item) => { for (let j = 0; j < rows; j++) { const sy = y + Math.round((j + 1) * h / rows) - 2; P(x, sy, w, 1, '#8a8f98'); for (let ix = x + 1; ix < x + w - 4; ix += 5) item(ix, sy, j) } }
    const base = wall => { P(0, 0, 128, 112, wall); P(0, 0, 7, 112, '#d8d4cc'); P(121, 0, 7, 112, '#d8d4cc'); P(6, 0, 1, 112, '#aaa69c'); P(121, 0, 1, 112, '#aaa69c') }
    const lantern = x => { P(x, 10, 8, 10, '#d9382f'); P(x + 1, 8, 6, 2, '#e8c84a'); P(x + 3, 20, 2, 4, '#e8c84a'); P(x + 1, 12, 1, 6, '#ff7a66') }
    base(C.light)
    if (kind === 'conv') {
      P(7, 0, 114, 5, C.s1); P(7, 5, 114, 4, C.s2); P(7, 9, 114, 5, C.s3)
      glass(9, 18, 50, 88, '#3a4654'); door(62, 34); glass(99, 18, 21, 88, '#3a4654')
      shelves(11, 36, 46, 68, 4, (x, y) => P(x, y - 6, 4, 6, pickC(GOODS)))
      P(101, 30, 16, 22, '#ffffff'); P(103, 33, 12, 6, C.s1); P(103, 42, 12, 2, '#999999'); P(103, 46, 8, 2, '#999999')
    } else if (kind === 'eat') {
      P(7, 0, 114, 106, '#3b2f28'); P(7, 0, 114, 6, C.main)
      P(58, 12, 58, 26, '#f4eedc'); for (let i = 0; i < 5; i++) { P(62, 16 + i * 4, 18 + Math.floor(r() * 22), 2, '#444444'); P(104, 16 + i * 4, 8, 2, '#c0392b') }
      P(60, 72, 26, 3, '#8a6a48'); P(62, 75, 2, 14, '#6a4e34'); P(82, 75, 2, 14, '#6a4e34'); P(54, 82, 6, 9, C.main); P(88, 82, 6, 9, C.main); P(96, 72, 22, 3, '#8a6a48'); P(104, 75, 2, 14, '#6a4e34')
      P(9, 62, 44, 44, '#c9c9c9'); P(9, 62, 44, 3, '#eeeeee'); P(9, 80, 44, 1, '#9a9a9a')
      P(14, 52, 12, 10, '#8a8f98'); P(13, 51, 14, 2, '#b9bec6'); P(32, 54, 14, 8, '#8a8f98'); P(31, 53, 16, 2, '#b9bec6')
      for (let i = 0; i < 9; i++) P(15 + Math.floor(r() * 28), 34 + Math.floor(r() * 16), 2, 2, '#ffffff66')
      lantern(12); lantern(34)
    } else if (kind === 'stall') {
      P(7, 0, 114, 106, '#40342c'); for (let x = 12; x < 118; x += 12) { P(x, 8, 3, 4, '#ffe08a'); P(x + 1, 6, 1, 2, '#555555') } P(7, 6, 114, 1, '#555555')
      P(18, 38, 92, 22, '#cfe3ee'); P(18, 38, 92, 2, '#aab4bc'); P(18, 58, 92, 2, '#aab4bc'); for (let x = 22; x < 106; x += 7) P(x, 46 + Math.floor(r() * 6), 5, 5, pickC(['#c98a44', '#e0b060', '#a86a30', '#d9534f', '#e8d8a0']))
      P(14, 60, 100, 40, C.main); P(14, 60, 100, 4, C.accent); for (let x = 18; x < 112; x += 8) P(x, 66, 1, 34, '#00000022')
      P(22, 98, 12, 12, '#222222'); P(26, 102, 4, 4, '#888888'); P(94, 98, 12, 12, '#222222'); P(98, 102, 4, 4, '#888888')
    } else if (kind === 'drink') {
      P(10, 4, 108, 28, '#fffdf2'); for (let col = 0; col < 3; col++) for (let i = 0; i < 5; i++) { P(14 + col * 36, 8 + i * 5, 14 + Math.floor(r() * 10), 2, '#555555'); P(40 + col * 36, 8 + i * 5, 5, 2, C.main) }
      P(14, 38, 100, 34, '#2c3340'); for (let i = 0; i < 3; i++) { P(20 + i * 16, 44, 10, 22, '#b9bec6'); P(22 + i * 16, 48, 6, 6, '#4a5a6a') } for (let i = 0; i < 4; i++) P(76 + i * 8, 58, 6, 10, '#ffffff')
      P(10, 72, 108, 34, C.main); P(10, 72, 108, 4, C.accent)
      P(54, 82, 18, 18, '#ffffff'); P(56, 80, 14, 2, '#ffffff'); P(64, 72, 2, 10, C.accent); for (let i = 0; i < 6; i++) P(56 + (i % 3) * 5, 94 - Math.floor(i / 3) * 4, 3, 3, '#3a2a20')
    } else if (kind === 'bakery') {
      base('#f3e4c8'); glass(9, 18, 74, 88, '#4a3a2c'); shelves(11, 24, 70, 78, 4, (x, y) => { P(x, y - 4, 4, 4, pickC(['#c98a44', '#e0b060', '#a86a30', '#f0d090'])); P(x + 1, y - 5, 2, 1, '#f4e0b0') }); door(86, 34, '#4a3a2c')
    } else if (kind === 'clothes') {
      glass(9, 14, 74, 92, '#39424e'); for (let i = 0; i < 3; i++) { const x = 16 + i * 23, col = pickC(GOODS); P(x + 3, 34, 6, 6, '#e9c8a8'); P(x + 1, 41, 10, 22, col); P(x, 63, 12, 20, col); P(x + 5, 83, 2, 20, '#b9bec6'); P(x + 1, 102, 10, 2, '#8a8f98') }
      P(12, 17, 24, 10, '#d9382f'); P(15, 20, 18, 1, '#ffffff'); P(15, 23, 12, 1, '#ffffff'); door(86, 34)
    } else if (kind === 'optic') {
      glass(9, 14, 74, 92, '#e4ecf1'); shelves(12, 22, 68, 80, 5, (x, y) => { if ((x - 13) % 10) return; P(x, y - 4, 4, 3, '#333333'); P(x + 6, y - 4, 4, 3, '#333333'); P(x + 4, y - 3, 2, 1, '#333333') }); door(86, 34)
      P(96, 6, 8, 6, C.main); P(108, 6, 8, 6, C.main); P(104, 8, 4, 2, C.main)
    } else if (kind === 'tech') {
      glass(9, 14, 74, 92, '#1f2a3a'); P(14, 20, 42, 26, '#111111'); for (let i = 0; i < 24; i++) P(16, 22 + i, 38, 1, i < 12 ? '#3b7dd8' : '#56a0e8'); P(22, 30, 14, 8, '#ffffff55')
      for (let i = 0; i < 6; i++) { P(14 + i * 11, 62, 8, 14, '#0b0e1f'); P(15 + i * 11, 63, 6, 11, pickC(['#6ad0ff', '#ffd98a', '#8ff0b0', '#ff9ab0'])) } P(12, 78, 70, 2, '#8a8f98'); P(60, 22, 20, 30, '#0b0e1f'); P(62, 24, 16, 24, '#8ff0b0'); door(86, 34)
    } else if (kind === 'drug') {
      base('#eef6ee'); P(100, 4, 16, 16, '#ffffff'); P(106, 6, 4, 12, C.main); P(102, 10, 12, 4, C.main)
      glass(9, 22, 74, 84, '#dfe9e4'); shelves(11, 26, 70, 78, 5, (x, y) => { const h = 4 + Math.floor(r() * 4); P(x, y - h, 3, h, pickC(['#ffffff', '#3b9a6b', '#3b7dd8', '#e0a030', '#d9534f'])); P(x, y - h - 1, 3, 1, '#666666') }); door(86, 34, '#b9cfc4')
    } else if (kind === 'clinic') {
      base('#f4f6f8'); P(7, 0, 114, 8, C.main); P(20, 12, 6, 16, C.main); P(15, 17, 16, 6, C.main)
      glass(9, 34, 50, 72, '#cfdbe6'); for (let y = 40; y < 104; y += 4) P(11, y, 46, 1, '#e4ecf2'); door(64, 40, '#9fb4c6')
      P(108, 40, 12, 40, '#ffffff'); for (let i = 0; i < 8; i++) P(110, 44 + i * 4, 8, 1, '#8a8f98')
    } else if (kind === 'bank') {
      base('#d5d2cb'); for (let y = 12; y < 106; y += 12) P(7, y, 114, 1, '#bdb9b0'); P(7, 0, 114, 8, C.main)
      P(9, 26, 50, 80, '#2b3350'); for (let i = 0; i < 2; i++) { const x = 13 + i * 23; P(x, 44, 19, 50, '#c9ccd0'); P(x + 2, 48, 15, 11, '#3bbde0'); P(x + 4, 51, 8, 1, '#ffffff'); P(x + 4, 63, 11, 8, '#555555'); P(x + 3, 76, 13, 2, '#222222'); P(x + 6, 36, 8, 5, C.main) }
      door(64, 46)
    } else if (kind === 'beauty') {
      glass(9, 14, 72, 92, '#3a2f3f'); for (let i = 0; i < 2; i++) { const x = 16 + i * 32; P(x, 28, 20, 32, '#b9d0dc'); P(x, 28, 20, 2, C.accent); P(x + 2, 32, 6, 1, '#ffffff'); P(x + 3, 70, 14, 20, '#111111'); P(x + 1, 66, 18, 5, '#222222'); P(x + 9, 90, 2, 12, '#888888') }
      door(84, 28, '#3a2f3f'); P(113, 22, 7, 62, '#ffffff'); for (let y = 22; y < 84; y++) { const k = (y >> 2) % 3; P(113 + (y % 4 < 2 ? 0 : 3), y, 4, 1, k === 0 ? '#d9382f' : k === 1 ? '#3b7dd8' : '#ffffff') } P(112, 20, 9, 2, '#c9ccd0'); P(112, 84, 9, 2, '#c9ccd0')
    } else if (kind === 'garage') {
      P(7, 0, 114, 106, '#2a2a2e'); for (let y = 0; y < 14; y += 3) { P(7, y, 114, 2, '#bcbfc3'); P(7, y + 2, 114, 1, '#9da0a5') }
      P(90, 20, 28, 30, '#6a4e34'); for (let i = 0; i < 5; i++) { P(93 + i * 5, 23, 2, 10 + Math.floor(r() * 8), '#c9ccd0'); P(92 + i * 5, 38 + Math.floor(r() * 6), 4, 2, '#d9534f') }
      P(40, 74, 40, 10, C.main); P(46, 68, 20, 6, '#222222'); P(72, 58, 3, 16, '#888888'); P(68, 56, 12, 3, '#555555'); P(76, 70, 8, 10, C.main); P(42, 84, 12, 12, '#111111'); P(46, 88, 4, 4, '#777777'); P(70, 84, 12, 12, '#111111'); P(74, 88, 4, 4, '#777777')
      for (let i = 0; i < 5; i++) { P(12, 98 - i * 8, 20, 7, '#111111'); P(17, 100 - i * 8, 10, 3, '#444444') } P(96, 82, 12, 24, '#3b7dd8'); P(96, 88, 12, 2, '#e8c84a'); P(109, 86, 10, 20, '#d9534f')
    } else if (kind === 'market') {
      P(7, 0, 114, 106, '#3a332c'); P(7, 0, 114, 10, C.main); for (let x = 16; x < 116; x += 20) { P(x, 14, 2, 8, '#555555'); P(x - 2, 22, 6, 5, '#ffe08a') }
      for (let j = 0; j < 3; j++) for (let i = 0; i < 6; i++) { const x = 9 + i * 19, y = 58 + j * 16, col = pickC(['#d9382f', '#f08a24', '#5aa83a', '#f0d030', '#8a4a9a', '#e86a6a']); P(x, y + 4, 17, 11, '#b08a5a'); P(x, y + 4, 17, 1, '#d8b488'); for (let k = 0; k < 5; k++) P(x + 1 + k * 3, y + (k % 2), 4, 4, col) }
      P(40, 30, 48, 20, '#2f6b3a'); for (let i = 0; i < 3; i++) P(44, 34 + i * 5, 40 - i * 8, 2, '#ffffff')
    } else if (kind === 'temple') {
      P(7, 0, 114, 106, '#6a1f1a'); P(12, 0, 10, 106, '#c0392b'); P(106, 0, 10, 106, '#c0392b'); P(14, 0, 2, 106, '#e06a5a'); P(108, 0, 2, 106, '#e06a5a')
      P(38, 4, 52, 18, '#c9a03a'); P(40, 6, 48, 14, '#1d1d1d'); for (let i = 0; i < 4; i++) P(45 + i * 10, 9, 7, 8, '#e8c84a')
      for (let i = 0; i < 2; i++) { const x = 28 + i * 37; P(x, 30, 35, 76, '#8a2a22'); P(x + 1, 31, 33, 1, '#c9a03a'); P(x + 10, 44, 15, 14, '#e9c8a8'); P(x + 6, 58, 23, 34, i ? '#2f6b9a' : '#2f8a5a'); P(x + 8, 62, 19, 3, '#e8c84a'); P(x + 14, 38, 7, 6, '#1d1d1d') }
      lantern(24); lantern(96); P(54, 92, 20, 14, '#c9a03a'); P(52, 90, 24, 3, '#e8c84a')
    } else if (kind === 'neon') {
      P(7, 0, 114, 106, '#1a1630'); P(12, 6, 104, 2, C.accent); P(12, 100, 104, 2, C.accent); P(12, 6, 2, 96, C.accent); P(114, 6, 2, 96, C.accent); P(16, 10, 96, 88, '#0d0b1c')
      P(50, 40, 28, 62, '#2a2540'); P(63, 40, 2, 62, '#4a4470'); P(58, 70, 2, 8, C.main); P(68, 70, 2, 8, C.main)
      P(24, 22, 2, 16, C.main); P(26, 22, 10, 2, C.main); P(34, 22, 2, 12, C.main); P(20, 36, 6, 5, C.main); P(30, 32, 6, 5, C.main)
      for (let i = 0; i < 5; i++) { P(88 + i * 2, 20 + Math.abs(2 - i) * 3, 2, 14 - Math.abs(2 - i) * 6 + 6, '#6ad0ff') } for (let i = 0; i < 12; i++) P(18 + Math.floor(r() * 90), 12 + Math.floor(r() * 24), 1, 1, '#ffffff')
    } else if (kind === 'estate') {
      base('#f4f1ea'); glass(9, 14, 110, 92, '#dfe6ea'); for (let j = 0; j < 4; j++) for (let i = 0; i < 5; i++) { const x = 14 + i * 21, y = 20 + j * 20; P(x, y, 17, 15, '#ffffff'); P(x, y, 17, 3, i % 2 ? C.main : C.accent); P(x + 2, y + 5, 8, 5, '#b9d0dc'); P(x + 11, y + 6, 4, 1, '#888888'); P(x + 2, y + 12, 12, 1, '#888888') }
    } else if (kind === 'retail') {
      glass(9, 14, 74, 92, '#34404c'); shelves(11, 20, 70, 82, 4, (x, y) => { const h = 4 + Math.floor(r() * 8); P(x, y - h, 4, h, r() < 0.4 ? C.main : pickC(GOODS)) }); door(86, 34); P(12, 17, 20, 8, C.accent)
    } else {
      base('#e6e3dc'); P(12, 24, 60, 52, '#8a8f98'); P(13, 25, 58, 50, '#c9d4dc'); for (let y = 26; y < 75; y += 3) P(13, y, 58, 1, '#eef2f5'); P(41, 25, 1, 50, '#8a8f98')
      P(82, 30, 34, 76, '#6a5a4a'); P(84, 32, 30, 34, '#7a6a58'); P(84, 70, 30, 34, '#7a6a58'); P(110, 66, 3, 6, '#c9a03a'); P(84, 14, 30, 10, C.main); P(87, 18, 24, 2, '#ffffff')
      P(14, 84, 14, 16, '#b06a48'); P(12, 72, 18, 12, '#4f8f4a'); P(16, 68, 8, 6, '#6fb060')
    }
    P(0, 106, 128, 6, '#9a968e'); P(0, 106, 128, 1, '#c4c0b6')
    return cv
  }

  return { walls, shops, roof, tin, trees, front }
})()
