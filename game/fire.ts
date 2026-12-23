/**
 * A small fire simulation. Burning things add heat to a grid covering the screen; every frame the heat
 * rises through turbulent air and cools, and what is left is coloured by temperature.
 */
const CELL = 2;                                      // screen px per grid cell
const RISE = 1.15;                                   // cells per frame
const N = 128;                                       // noise tile size, a power of two

/** Tileable cloud noise, 0..1. */
function makeNoise() {
  const out = new Float32Array(N * N)
  let total = 0
  for (const [size, amp] of [[8, 1], [16, 0.6], [32, 0.35]]) {
    const grid = Float32Array.from({ length: size * size }, Math.random), step = N / size
    const ease = (t: number) => t * t * (3 - 2 * t)
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const gx = Math.floor(x / step), gy = Math.floor(y / step), fx = ease(x / step - gx), fy = ease(y / step - gy)
      const at = (i: number, j: number) => grid[((gy + j) % size) * size + ((gx + i) % size)]
      out[y * N + x] += amp * ((at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy)
    }
    total += amp
  }
  return out.map((v) => Math.max(0, Math.min(1, (v / total - 0.5) * 1.7 + 0.5)))
}

/** Temperature -> colour: clear, deep red, orange, yellow, near white. */
function makePalette() {
  const stops = [[0, 70, 5, 0, 0], [0.12, 120, 14, 0, 0.16], [0.3, 205, 42, 4, 0.6], [0.5, 250, 105, 12, 0.86], [0.74, 255, 188, 58, 0.95], [1, 255, 244, 205, 1]]
  const rgba = new Uint8ClampedArray(256 * 4)
  for (let i = 0; i < 256; i++) {
    const t = i / 255, k = Math.max(1, stops.findIndex((s) => s[0] >= t)), a = stops[k - 1], b = stops[k], f = (t - a[0]) / (b[0] - a[0])
    for (let c = 0; c < 4; c++) rgba[i * 4 + c] = (a[c + 1] + (b[c + 1] - a[c + 1]) * f) * (c === 3 ? 255 : 1)
  }
  return new Uint32Array(rgba.buffer)
}

/** Grid cells covered by a letter's strokes, as x, y pairs relative to its top-left corner. */
export type Mask = Int16Array;

export function createFire() {
  const noise = makeNoise(), palette = makePalette()
  const cv = document.createElement("canvas"), cx = cv.getContext("2d")!
  const glow = document.createElement("canvas"), gx = glow.getContext("2d")!
  const probe = document.createElement("canvas"), px = probe.getContext("2d", { willReadFrequently: true })!
  let w = 0, h = 0, heat = new Float32Array(0), next = heat, img = new ImageData(1, 1), pixels = new Uint32Array(1)
  let x0 = 0, x1 = -1, y0 = 0, y1 = -1               // the part of the grid that is hot
  let cam = 0, tick = 0

  const touch = (x: number, y: number) => {
    if (x1 < x0) { x0 = x1 = x; y0 = y1 = y; return }
    if (x < x0) x0 = x; else if (x > x1) x1 = x
    if (y < y0) y0 = y; else if (y > y1) y1 = y
  }
  const add = (x: number, y: number, v: number) => {
    if (x < 1 || y < 1 || x >= w - 2 || y >= h - 2) return
    const i = y * w + x
    if (v > heat[i]) { heat[i] = v; touch(x, y) }
  }

  return {
    resize(width: number, height: number) {
      w = Math.ceil(width / CELL) + 2; h = Math.ceil(height / CELL) + 2
      heat = new Float32Array(w * h); next = new Float32Array(w * h)
      cv.width = w; cv.height = h; glow.width = Math.ceil(w / 8) + 4; glow.height = Math.ceil(h / 8) + 4
      img = cx.createImageData(w, h); pixels = new Uint32Array(img.data.buffer)
      x1 = x0 - 1
    },

    /** Trace the letter shown by el so that the fire comes off its strokes. */
    mask(el: HTMLElement): Mask {
      const cs = getComputedStyle(el), r = el.getBoundingClientRect()
      const mw = Math.max(1, Math.ceil(r.width / CELL) + 1), mh = Math.max(1, Math.ceil(r.height / CELL) + 1)
      probe.width = mw; probe.height = mh
      px.scale(1 / CELL, 1 / CELL)
      px.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
      const text = el.textContent ?? ""
      px.fillText(cs.textTransform === "uppercase" ? text.toUpperCase() : text, 0, px.measureText("x").fontBoundingBoxAscent)
      const data = px.getImageData(0, 0, mw, mh).data, cells: number[] = []
      for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) if (data[(y * mw + x) * 4 + 3] > 70) cells.push(x, y)
      return Int16Array.from(cells)
    },

    /** Heat up a traced letter whose top-left corner is at (x, y) on screen. */
    burn(mask: Mask, x: number, y: number, power: number) {
      const cx0 = Math.round(x / CELL), cy0 = Math.round(y / CELL)
      if (cy0 > h || cy0 < -60) return
      for (let i = 0; i < mask.length; i += 2) if (Math.random() < 0.6) add(cx0 + mask[i], cy0 + mask[i + 1], power * (0.75 + Math.random() * 0.4))
    },

    /** A ragged ball of heat, for explosions. */
    ball(x: number, y: number, radius: number, power: number) {
      const bx = Math.round(x / CELL), by = Math.round(y / CELL), r = Math.ceil(radius / CELL)
      for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) {
        const d = Math.hypot(i, j) / r, n = noise[((by + j) * 3 & (N - 1)) * N + ((bx + i) * 3 & (N - 1))]
        if (d < 0.55 + n * 0.45) add(bx + i, by + j, power * (1.1 - d * 0.6) * (0.6 + n * 0.6))
      }
    },

    /** Advance one frame. camera is the page scroll, so flames stay put on the page while it moves. */
    step(camera: number) {
      const scroll = (camera - cam) / CELL
      cam = camera; tick++
      if (x1 < x0) return
      const ax = Math.max(1, x0 - 3), bx = Math.min(w - 3, x1 + 3)
      const ay = Math.max(1, Math.floor(y0 - 3 - Math.max(0, scroll))), by = Math.min(h - 3, Math.ceil(y1 + 2 - Math.min(0, scroll)))
      next.fill(0); x1 = x0 - 1
      const page = Math.round(camera / CELL), up = Math.round(tick * 1.3), up2 = Math.round(tick * 0.7), m = N - 1
      let nx0 = w, nx1 = -1, ny0 = h, ny1 = -1
      for (let y = ay; y <= by; y++) {
        const r1 = ((y + page + up) * 2 & m) * N, r2 = ((y + page + up2) & m) * N
        const sy = y + RISE + scroll
        if (sy < 0 || sy >= h - 1) continue
        const iy = Math.floor(sy), fy = sy - iy, row = iy * w
        for (let x = ax; x <= bx; x++) {
          const fine = noise[r1 + (x * 3 & m)], wide = noise[r2 + (x + 37 & m)]
          const sx = x + (wide - 0.5) * 1.9 + (fine - 0.5) * 0.9
          if (sx < 0 || sx >= w - 1) continue
          const ix = Math.floor(sx), fx = sx - ix, i = row + ix
          const v = (heat[i] * (1 - fx) + heat[i + 1] * fx) * (1 - fy) + (heat[i + w] * (1 - fx) + heat[i + w + 1] * fx) * fy
          if (v <= 0) continue
          const left = v * 0.985 - 0.012 - fine * fine * 0.085          // uneven cooling is what tears the flames into tongues
          if (left <= 0.02) continue
          next[y * w + x] = left
          if (x < nx0) nx0 = x
          if (x > nx1) nx1 = x
          if (y < ny0) ny0 = y
          if (y > ny1) ny1 = y
        }
      }
      ;[heat, next] = [next, heat]
      if (nx1 >= 0) { x0 = nx0; x1 = nx1; y0 = ny0; y1 = ny1 }
    },

    draw(ctx: CanvasRenderingContext2D) {
      if (x1 < x0) return
      for (let y = y0; y <= y1; y++) for (let i = y * w + x0, end = y * w + x1; i <= end; i++) pixels[i] = palette[Math.min(255, heat[i] * 255) | 0]
      const bw = x1 - x0 + 1, bh = y1 - y0 + 1
      cx.clearRect(0, 0, w, h)
      cx.putImageData(img, 0, 0, x0, y0, bw, bh)
      // light spilling onto the page: the fire shrunk, smeared while it is tiny, and blown up again
      const m = 2, gw = Math.min(glow.width, Math.ceil(bw / 8) + m * 2), gh = Math.min(glow.height, Math.ceil(bh / 8) + m * 2)
      gx.clearRect(0, 0, glow.width, glow.height)
      gx.globalAlpha = 0.3
      for (const [dx, dy] of [[-0.7, 0], [0.7, 0], [0, -0.9], [0, 0.5]]) gx.drawImage(cv, x0, y0, bw, bh, m + dx, m + dy, bw / 8, bh / 8)
      // only the hot part of the screen is painted: filling all of it every frame is what costs time
      const g = CELL * 8
      ctx.save()
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "low"; ctx.globalCompositeOperation = "lighter"
      ctx.drawImage(glow, 0, 0, gw, gh, x0 * CELL - m * g, y0 * CELL - m * g, gw * g, gh * g)
      ctx.drawImage(cv, x0, y0, bw, bh, x0 * CELL, y0 * CELL, bw * CELL, bh * CELL)
      ctx.restore()
    },
  }
}
