// 程序化像素角色與樹木。每個角色是一張 3 幀 × 4 方向的圖集（每格 16×24 像素）。
// 方向：0 朝下（面向鏡頭）、1 朝左、2 朝右、3 朝上（背對鏡頭）
window.Sprites = (() => {
  const CW = 16, CH = 24, OUTLINE = '#2a2230'

  function shade(hex, f) {
    const n = parseInt(hex.replace('#', ''), 16)
    const c = [n >> 16, (n >> 8) & 255, n & 255].map(v => Math.max(0, Math.min(255, Math.round(f > 1 ? v + (255 - v) * (f - 1) : v * f))))
    return '#' + c.map(v => v.toString(16).padStart(2, '0')).join('')
  }
  const hx = c => (c[0] === '#' ? c : '#' + c)

  function frame(o, dir, step) {
    const g = Array.from({ length: CH }, () => Array(CW).fill(null))
    const set = (x, y, c) => { if (x >= 0 && x < CW && y + 1 >= 0 && y + 1 < CH) g[y + 1][x] = c }
    const rect = (x, y, w, h, c) => { for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) set(x + i, y + j, c) }
    const skin = hx(o.skin), hair = hx(o.hair), top = hx(o.top), bottom = hx(o.bottom)
    const accC = hx(o.accColor || 'e0a030'), shoe = '#3a3038', eye = '#2a2230'
    const side = dir === 1 || dir === 2
    const lift = step === 1 ? [1, 0] : step === 2 ? [0, 1] : [0, 0]

    if (!side) {
      // 腿與鞋
      rect(5, 17, 2, 4 - lift[0], bottom); rect(9, 17, 2, 4 - lift[1], bottom); rect(7, 17, 2, 1, bottom)
      rect(5, 21 - lift[0], 2, 1, shoe); rect(9, 21 - lift[1], 2, 1, shoe)
      // 身體與手
      rect(4, 10, 8, 7, top); rect(4, 16, 8, 1, shade(top, 0.8))
      rect(3, 10, 1, 5, shade(top, 0.9)); rect(12, 10, 1, 5, shade(top, 0.9))
      set(3, 15 - lift[1], skin); set(12, 15 - lift[0], skin)
      // 頭
      rect(4, 3, 8, 7, skin); rect(5, 9, 6, 1, shade(skin, 0.88))
      if (dir === 0) {
        set(7, 10, skin); set(8, 10, skin)
        rect(6, 6, 1, 2, eye); rect(9, 6, 1, 2, eye)
        set(5, 8, shade(skin, 0.9)); set(10, 8, shade(skin, 0.9))
        if (o.style === 3) { rect(5, 1, 6, 1, hair); rect(4, 2, 8, 1, hair) }
        else {
          rect(4, 1, 8, 2, hair); rect(4, 3, 8, 1, hair); set(4, 4, hair); set(11, 4, hair)
          if (o.style === 0) { set(5, 4, hair) }
          if (o.style === 1) { rect(3, 3, 1, 8, hair); rect(12, 3, 1, 8, hair); set(4, 5, hair); set(11, 5, hair) }
          if (o.style === 2) { set(5, 0, hair); set(8, 0, hair); set(10, 0, hair); set(6, 4, hair); set(9, 4, hair) }
        }
        if (o.acc === 'glasses') { rect(5, 6, 3, 1, '#3b3f55'); rect(8, 6, 3, 1, '#3b3f55'); set(5, 7, '#3b3f55'); set(7, 7, '#3b3f55'); set(8, 7, '#3b3f55'); set(10, 7, '#3b3f55') }
        if (o.acc === 'apron') { rect(5, 11, 6, 6, '#f4f1e8'); set(5, 10, '#f4f1e8'); set(10, 10, '#f4f1e8'); rect(7, 13, 2, 2, shade('#f4f1e8', 0.85)) }
        if (o.acc === 'backpack') { rect(4, 10, 1, 5, shade(accC, 0.8)); rect(11, 10, 1, 5, shade(accC, 0.8)) }
        if (o.acc === 'cap') { rect(4, 1, 8, 2, accC); rect(3, 3, 10, 1, shade(accC, 0.75)) }
      } else {
        // 背面
        if (o.style === 3) { rect(5, 1, 6, 1, hair); rect(4, 2, 8, 3, hair) }
        else {
          rect(4, 1, 8, 7, hair)
          if (o.style === 1) { rect(3, 3, 10, 7, hair); rect(4, 10, 8, 2, hair) }
          if (o.style === 2) { set(5, 0, hair); set(8, 0, hair); set(10, 0, hair) }
          rect(5, 8, 6, 1, shade(hair, 0.85))
        }
        if (o.acc === 'apron') { rect(7, 11, 2, 1, '#f4f1e8'); set(4, 13, '#f4f1e8'); set(11, 13, '#f4f1e8'); rect(4, 13, 8, 1, '#f4f1e8') }
        if (o.acc === 'backpack') { rect(5, 10, 6, 6, accC); rect(5, 15, 6, 1, shade(accC, 0.75)); rect(7, 12, 2, 2, shade(accC, 1.3)) }
        if (o.acc === 'cap') { rect(4, 1, 8, 3, accC) }
      }
    } else {
      // 側面（先畫朝左，朝右時鏡射）
      if (step === 0) { rect(6, 17, 4, 4, bottom); rect(5, 21, 5, 1, shoe) }
      else if (step === 1) { rect(4, 17, 3, 3, bottom); rect(9, 17, 3, 4, bottom); rect(3, 20, 3, 1, shoe); rect(9, 21, 3, 1, shoe) }
      else { rect(5, 17, 3, 4, bottom); rect(8, 17, 3, 3, bottom); rect(4, 21, 3, 1, shoe); rect(9, 20, 3, 1, shoe) }
      rect(5, 10, 6, 7, top); rect(5, 16, 6, 1, shade(top, 0.8))
      const sw = step === 1 ? -1 : step === 2 ? 1 : 0
      rect(7 + sw, 10, 2, 5, shade(top, 0.85)); rect(7 + sw, 15, 2, 1, skin)
      rect(4, 3, 8, 7, skin); rect(5, 9, 6, 1, shade(skin, 0.88))
      rect(5, 6, 1, 2, eye)
      if (o.style === 3) { rect(5, 1, 6, 1, hair); rect(4, 2, 8, 1, hair); rect(9, 3, 3, 2, hair) }
      else {
        rect(4, 1, 8, 2, hair); rect(4, 3, 4, 1, hair); rect(8, 3, 4, 5, hair)
        if (o.style === 1) rect(9, 3, 4, 8, hair)
        if (o.style === 2) { set(5, 0, hair); set(8, 0, hair); set(10, 0, hair) }
      }
      if (o.acc === 'glasses') { rect(4, 6, 3, 1, '#3b3f55'); set(4, 7, '#3b3f55'); set(6, 7, '#3b3f55') }
      if (o.acc === 'apron') { rect(5, 11, 2, 6, '#f4f1e8') }
      if (o.acc === 'backpack') { rect(11, 10, 2, 6, accC); set(11, 15, shade(accC, 0.75)); set(12, 15, shade(accC, 0.75)) }
      if (o.acc === 'cap') { rect(4, 1, 8, 2, accC); rect(2, 3, 5, 1, shade(accC, 0.75)) }
      if (dir === 2) for (const row of g) row.reverse()
    }
    // 走路時整體上下 1 像素的彈跳感由 3D 位置處理，這裡只補外框線
    const out = g.map(r => r.slice())
    for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
      if (g[y][x]) continue
      if ((g[y - 1] && g[y - 1][x]) || (g[y + 1] && g[y + 1][x]) || g[y][x - 1] || g[y][x + 1]) out[y][x] = OUTLINE
    }
    return out
  }

  function paint(ctx, o, dir, step, ox, oy, scale = 1, flat = null) {
    const g = frame(o, dir, step)
    for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
      if (!g[y][x]) continue
      ctx.fillStyle = flat || g[y][x]
      ctx.fillRect(ox + x * scale, oy + y * scale, scale, scale)
    }
  }

  // 圖集：橫向 3 幀、縱向 4 方向。flat 給顏色時輸出單色剪影（被建物擋住時用）
  function sheet(o, flat = null) {
    const c = document.createElement('canvas')
    c.width = CW * 3; c.height = CH * 4
    const ctx = c.getContext('2d')
    for (let d = 0; d < 4; d++) for (let s = 0; s < 3; s++) paint(ctx, o, d, s, s * CW, d * CH, 1, flat)
    return c
  }

  function tree(variant) {
    const w = 32, h = 40, c = document.createElement('canvas')
    c.width = w; c.height = h
    const ctx = c.getContext('2d'), g = Array.from({ length: h }, () => Array(w).fill(null))
    const disc = (cx, cy, r, col) => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if ((x - cx) ** 2 + ((y - cy) * 1.1) ** 2 <= r * r) g[y][x] = col }
    const pal = [['#3f7d3c', '#56a04a', '#7cc25e'], ['#2f6b4a', '#3f8a5c', '#62b07a'], ['#5a7d2c', '#78a03a', '#a3c855']][variant]
    for (let y = 26; y < 39; y++) for (let x = 14; x < 18; x++) g[y][x] = x === 17 ? '#5a4030' : '#7a583c'
    if (variant === 0) { disc(16, 16, 12, pal[0]); disc(14, 14, 9, pal[1]); disc(12, 11, 4, pal[2]) }
    if (variant === 1) { disc(16, 20, 9, pal[0]); disc(16, 12, 7, pal[0]); disc(15, 18, 6, pal[1]); disc(15, 10, 4, pal[1]); disc(14, 8, 2, pal[2]) }
    if (variant === 2) { disc(10, 19, 8, pal[0]); disc(22, 17, 8, pal[0]); disc(16, 12, 8, pal[0]); disc(9, 17, 5, pal[1]); disc(21, 15, 5, pal[1]); disc(15, 10, 5, pal[1]); disc(13, 8, 2, pal[2]) }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let col = g[y][x]
      if (!col && ((g[y - 1] && g[y - 1][x]) || (g[y + 1] && g[y + 1][x]) || g[y][x - 1] || g[y][x + 1])) col = '#1f3a2a'
      if (col) { ctx.fillStyle = col; ctx.fillRect(x, y, 1, 1) }
    }
    return c
  }

  return { CW, CH, paint, sheet, tree, shade }
})()
