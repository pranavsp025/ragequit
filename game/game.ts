import { createFire, type Mask } from "./fire";
import { findPane, lettersNear, putBack, type Letter } from "./letters";
import soldier1 from "./soldier-1.png?inline";
import soldier2 from "./soldier-2.png?inline";
import soldier3 from "./soldier-3.png?inline";
import nightops1 from "./nightops-1.png?inline";
import nightops2 from "./nightops-2.png?inline";
import nightops3 from "./nightops-3.png?inline";

/**
 * A run-and-gun game played on the page itself: every letter is a platform tile and a target.
 * Ported from the portfolio's TextRunner. letters.ts finds the text and boxes of the page, bar.ts is the bar at the bottom.
 */

const ART = 0.4;                                     // the sheets are stored at 40% of artwork size
const SH = 62, SW = 40;                              // sprite size on screen
const K = SH / 587;                                  // artwork -> screen
const CX = 234, FEET = 597;                          // artwork point that sits at the bottom centre of the sprite
const HB = { x: 10, w: 20 };                         // hitbox (relative to sprite left)
const G = 0.7, JUMP = 12.5, WALK = 3.2, RUN = 6.2, BULLET = 15;
const FRAME = 1000 / 60;                             // the game advances 60 times a second, also on 90-144 Hz screens

type Part = { sx: number; sy: number; w: number; h: number; px: number; py: number; x: number; y: number };
// sx/sy/w/h: cell in the sheet, px/py: pivot inside the cell, x/y: where that pivot sits on the soldier
const PARTS = {
  body: { sx: 0, sy: 0, w: 430, h: 630, px: 234, py: 462, x: 234, y: 462 },
  front: { sx: 430, sy: 0, w: 430, h: 630, px: 274, py: 452, x: 274, y: 452 },
  back: { sx: 860, sy: 0, w: 430, h: 630, px: 178, py: 452, x: 178, y: 452 },
  farArm: { sx: 0, sy: 630, w: 430, h: 630, px: 340, py: 326, x: 340, y: 326 },
  gunArm: { sx: 430, sy: 630, w: 520, h: 240, px: 80, py: 120, x: 0, y: 0 },      // placed at the soldier's shoulder
  pad: { sx: 960, sy: 630, w: 170, h: 150, px: 0, py: 0, x: 0, y: 250 },          // armour that stays put while the arm turns under it
} satisfies Record<string, Part>;

/** rifle: one bullet. spread: three bullets, 45° apart. rocket: slow, explodes and takes out every letter in BLAST range. */
type Weapon = "rifle" | "spread" | "rocket";
const ROCKET = 10, BLAST = 75;                       // rocket speed and explosion radius, px
const SCORCH = 150;                                  // letters between BLAST and this distance may catch fire
const HEAT = 3, REACH = 26;                          // how many times a fire can jump on to a new letter, and how far, px
/** How a soldier looks: his sheet, and in artwork pixels where the arm sits on his body and where the muzzle is from there. */
type Look = { url: string; shoulder: { x: number; y: number }; barrel: { x: number; y: number }; pad?: boolean };
export type Soldier = { name: string; weapon: Weapon; at: number } & Look;
/** Upgrades, in order: `at` is how many letters must be destroyed to become this soldier. */
const RANKS: { name: string; weapon: Weapon; at: number }[] = [
  { name: "Recruit", weapon: "rifle", at: 0 },
  { name: "Commando", weapon: "spread", at: 25 },
  { name: "Juggernaut", weapon: "rocket", at: 100 },
];
export type Skin = "nightops" | "classic";
export const FIRST_SKIN: Skin = "nightops";
const LOOKS: Record<Skin, Look[]> = {
  nightops: [
    { url: nightops1, shoulder: { x: 125, y: 336 }, barrel: { x: 365, y: -40 } },
    { url: nightops2, shoulder: { x: 140, y: 322 }, barrel: { x: 412, y: -40 } },
    { url: nightops3, shoulder: { x: 80, y: 326 }, barrel: { x: 400, y: -24 }, pad: true },
  ],
  classic: [
    { url: soldier1, shoulder: { x: 125, y: 336 }, barrel: { x: 365, y: -14 } },
    { url: soldier2, shoulder: { x: 104, y: 322 }, barrel: { x: 365, y: -14 } },
    { url: soldier3, shoulder: { x: 68, y: 326 }, barrel: { x: 365, y: -14 }, pad: true },
  ],
};
const army = (skin: Skin): Soldier[] => RANKS.map((r, i) => ({ ...r, ...LOOKS[skin][i] }));
export const SOLDIERS: Record<Skin, Soldier[]> = { nightops: army("nightops"), classic: army("classic") };
export const levelFor = (kills: number) => RANKS.findLastIndex((r) => kills >= r.at);

const REJOIN = 500;                                 // ms you stay somewhere before he follows you there
const EMPTY = 0.1;                                   // a card breaks once no more than this share of its letters is left
const SAG = 90, TILT = 0.2;                          // how far its loose corner drops: at most this many px, and this angle
const GLOW = 45;                                     // frames the upgrade ring lasts

type Aim = "f" | "u" | "uf" | "d" | "df"
const ANGLE: Record<Aim, number> = { f: 0, u: -Math.PI / 2, uf: -Math.PI / 4, d: Math.PI / 2, df: Math.PI / 4 }

/** Angle from his shoulder to a point given relative to the sprite's top-left corner: 0 = straight ahead, positive = down. */
function angleTo({ shoulder }: Soldier, x: number, y: number, face: 1 | -1) {
  return Math.atan2(y - SH - (shoulder.y - FEET) * K, (x - SW / 2) * face - (shoulder.x - CX) * K)
}

/** Muzzle position on screen, relative to the sprite's top-left corner. */
function muzzle({ shoulder, barrel }: Soldier, a: number, face: 1 | -1) {
  const c = Math.cos(a), s = Math.sin(a)
  const ax = shoulder.x + barrel.x * c - barrel.y * s, ay = shoulder.y + barrel.x * s + barrel.y * c
  return { x: SW / 2 + face * (ax - CX) * K, y: SH + (ay - FEET) * K }
}

export type Mode = "mouse" | "keyboard";
type Char = { el: HTMLElement; x: number; y: number; w: number; h: number; alive: boolean; burning: boolean; color: string };
type Fire = { c: Char; t: number; life: number; heat: number; mask?: Mask };
type Smoke = { x: number; y: number; vx: number; life: number; max: number; r: number };   // t < 0: about to catch
type Bullet = { x: number; y: number; vx: number; vy: number; life: number; rocket: boolean };
type Bit = { x: number; y: number; vx: number; vy: number; life: number; color: string; s: number; g?: number };

type Card = { el: HTMLElement; chars: Char[]; broken: boolean };
type Swing = { el: HTMLElement; a: number; v: number; rest: number };

type Pose = { stride: number; air: boolean; moving: boolean; face: 1 | -1; aim: number; flash: boolean }

/** Distance from a point to the nearest edge of a letter's box (0 inside it). */
const distTo = (c: Char, x: number, y: number) => Math.hypot(x - Math.max(c.x, Math.min(x, c.x + c.w)), y - Math.max(c.y, Math.min(y, c.y + c.h)))

/** A soft grey puff, drawn once and stamped for every bit of smoke. */
function makePuff() {
  const cv = document.createElement("canvas"); cv.width = cv.height = 64
  const c = cv.getContext("2d")!, g = c.createRadialGradient(32, 32, 0, 32, 32, 32)
  g.addColorStop(0, "rgba(150,145,142,1)"); g.addColorStop(0.5, "rgba(130,126,124,.45)"); g.addColorStop(1, "rgba(120,116,114,0)")
  c.fillStyle = g; c.fillRect(0, 0, 64, 64)
  return cv
}

function drawSprite(ctx: CanvasRenderingContext2D, who: Soldier, sheet: HTMLImageElement, x: number, y: number, { stride, air, moving, face, aim, flash }: Pose) {
  if (!sheet.complete || !sheet.naturalWidth) return
  const part = (p: Part, angle = 0, dy = 0) => {
    ctx.save()
    ctx.translate(p.x, p.y + dy); ctx.rotate(angle)
    ctx.drawImage(sheet, p.sx * ART, p.sy * ART, p.w * ART, p.h * ART, -p.px, -p.py, p.w, p.h)
    ctx.restore()
  }
  const swing = air || !moving ? 0 : Math.sin(stride)
  const lift = air || !moving ? 0 : Math.cos(stride) * 26          // the leg travelling forward comes off the floor
  const bob = air || !moving ? 0 : -Math.abs(Math.cos(stride)) * 12
  ctx.save()
  ctx.translate(x + SW / 2, y + SH); ctx.scale(face * K, K); ctx.translate(-CX, -FEET)
  part(PARTS.farArm, air ? -0.7 : -swing * 0.5, bob)
  part(PARTS.back, air ? 0.55 : swing * 0.5, Math.min(0, lift))
  part(PARTS.front, air ? -0.5 : -swing * 0.5, Math.min(0, -lift))
  part(PARTS.body, 0, bob)
  part({ ...PARTS.gunArm, ...who.shoulder }, aim, bob)
  if (who.pad) part(PARTS.pad, 0, bob)
  ctx.restore()
  if (flash) {
    const m = muzzle(who, aim, face)
    ctx.fillStyle = "#ffd43b"; ctx.beginPath(); ctx.arc(x + m.x, y + m.y, 5, 0, Math.PI * 2); ctx.fill()
    ctx.fillStyle = "#fff8db"; ctx.beginPath(); ctx.arc(x + m.x, y + m.y, 2.5, 0, Math.PI * 2); ctx.fill()
  }
}

/** The outline of a card whose top corner on the loose side has been torn off. */
function torn(w: number, h: number, looseRight: boolean) {
  const edge = [[46, 0], [38, 11], [25, 8], [21, 23], [7, 26], [0, 42]].map(([x, y]) => [looseRight ? w - x : x, y])
  const pts = looseRight ? [[0, 0], ...edge, [w, h], [0, h]] : [[w, 0], ...edge, [0, h], [w, h]]
  return `polygon(${pts.map(([x, y]) => `${x}px ${y}px`).join(",")})`
}

export type Hooks = { onScore: (n: number) => void; onExit: () => void; onBar: (e: Event) => boolean };

/** Starts the game on this canvas. */
export function play(cv: HTMLCanvasElement, skin: Skin, { onScore, onExit, onBar }: Hooks) {
    let mode: Mode = "mouse"
    const root = document.documentElement, ctx = cv.getContext("2d")!
    const letters: Letter[] = []
    // many apps keep the page still and scroll a panel inside it: then that panel is the level
    const pane = findPane()
    const top = () => pane ? pane.scrollTop : scrollY
    const maxScroll = () => pane ? pane.scrollHeight - pane.clientHeight : Math.max(0, root.scrollHeight - innerHeight)
    const oldCursor = root.style.cursor
    root.style.cursor = "crosshair";
    (document.activeElement as HTMLElement | null)?.blur?.()       // or he would type into the page
    // all loaded up front, so an upgrade or another character is instant
    const load = (who: Soldier[]) => who.map((s) => { const i = new Image(); i.src = s.url; return i })
    const sheets: Record<Skin, HTMLImageElement[]> = { nightops: load(SOLDIERS.nightops), classic: load(SOLDIERS.classic) }
    const flames = createFire(), puff = makePuff(), smoke: Smoke[] = [], embers: Smoke[] = []
    const cards = new Map<Element, Card>()
    const cardOf = new Map<Char, Card>(), touched = new Set<Card>(), swings: Swing[] = [], broken: HTMLElement[] = []
    let chars: Char[] = [], rows = new Map<number, Char[]>()
    const ROW = 40
    const measure = () => {
      const sy = top(), sx = window.scrollX
      const seen = new Map<Element, DOMRect>()
      const cutOff = (l: Letter, x: number, y: number) => l.clips.some((e) => {
        const b = seen.get(e) ?? seen.set(e, e.getBoundingClientRect()).get(e)!
        return x < b.left || x > b.right || y < b.top || y > b.bottom
      })
      chars = letters.map((l, i) => {
        const { el } = l, r = el.getBoundingClientRect(), old = chars[i]
        const gone = r.right + sx < 0 || cutOff(l, r.left + r.width / 2, r.top + r.height / 2)
        const box = { x: r.left + sx, y: r.top + sy + r.height * 0.18, w: gone ? 0 : r.width, h: r.height * 0.7 }
        // keep the same object when re-measuring: fires hold on to it
        if (old) return Object.assign(old, box)
        const c: Char = { el, ...box, alive: true, burning: false, color: l.color }
        if (l.card) {
          const card = cards.get(l.card) ?? { el: l.card, chars: [], broken: false }
          cards.set(l.card, card); card.chars.push(c); cardOf.set(c, card)
        }
        return c
      })
      rows = new Map()
      for (const c of chars) {
        if (c.w < 1) continue
        for (let k = Math.floor(c.y / ROW); k <= Math.floor((c.y + c.h) / ROW); k++) (rows.get(k) ?? rows.set(k, []).get(k)!).push(c)
      }
    }
    const near = (y: number) => rows.get(Math.floor(y / ROW)) ?? []
    const resize = () => {
      const d = Math.min(2, devicePixelRatio || 1)                       // phones go up to 3-4x: not worth the painting
      cv.style.width = `${innerWidth}px`; cv.style.height = `${innerHeight}px`   // not 100vh, which ignores a phone's address bar
      cv.width = innerWidth * d; cv.height = innerHeight * d
      ctx.setTransform(d, 0, 0, d, 0, 0); ctx.imageSmoothingQuality = "high"
      flames.resize(innerWidth, innerHeight)
      measure()
    }
    /** Turn the text around the part of the page on screen into letters. More follows as you move down. */
    let readAt = top()
    const read = () => { readAt = top(); letters.push(...lettersNear(pane)) }
    read()
    resize()
    document.fonts?.ready.then(measure)

    const p = { x: 0, y: 0, vx: 0, vy: 0, face: 1 as 1 | -1, ground: false, drop: 0, cool: 0, flash: 0, t: 0, float: false }
    /** Drop in at the start of the content, just below the header; the camera follows the fall. */
    const respawn = () => {
      p.x = innerWidth * 0.1 + scrollX; p.y = cam + 70; p.vx = 0; p.vy = 0; p.drop = 0; p.ground = false
      rejoin()                                       // onto the text, if there is any in view
    }
    // camera: a float position we ease toward the target, so scrolling glides instead of stepping
    let cam = top(), setByUs = cam
    // When you scroll, the camera lets go of him and he stays where he is. Move him and it returns to him;
    // stay where you are for REJOIN ms and he comes to you instead.
    let free = false, look: number | null = null, lookedAt = 0
    const letGo = () => { free = true; lookedAt = performance.now() }
    /** Drop in on the part of the page being looked at, above its first line of surviving text. */
    const rejoin = () => {
      const top = cam + 70, seen = chars.filter((c) => c.alive && c.w >= 1 && c.y > top + SH && c.y < cam + innerHeight * 0.85)
      if (!seen.length) return                                           // nothing to stand on here
      const first = Math.min(...seen.map((c) => c.y))
      const spot = seen.filter((c) => c.y < first + 8).reduce((a, b) => (b.x < a.x ? b : a))
      p.x = Math.max(0, spot.x + spot.w / 2 - SW / 2); p.y = top; p.vx = 0; p.vy = 0; p.drop = 0; p.ground = false
    }
    respawn()
    // the wheel is applied in the game loop, so the page and the canvas move in the same frame
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey) return                                              // pinch / ctrl zoom
      e.preventDefault()
      const px = e.deltaY * (e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? innerHeight : 1)
      look = Math.max(0, Math.min(maxScroll(), (look ?? cam) + px))
      letGo()
    }
    // scrolled some other way: scrollbar, Page Up / Down, a nav link
    const onScroll = () => {
      if (Math.abs(top() - setByUs) < 2) return
      cam = setByUs = top(); look = null
      letGo()
    }
    addEventListener("wheel", onWheel, { passive: false })
    addEventListener("scroll", onScroll, { passive: true, capture: true })
    const bullets: Bullet[] = [], bits: Bit[] = [], blasts: { x: number; y: number; t: number }[] = [], fires: Fire[] = []
    const keys = new Set<string>()
    let kills = 0, level = 0, glow = 0, raf = 0

    const destroy = (c: Char, debris = 14, color = c.color) => {
      c.alive = false
      c.el.style.visibility = "hidden"
      for (let i = 0; i < debris; i++) bits.push({ x: c.x + Math.random() * c.w, y: c.y + Math.random() * c.h, vx: (Math.random() - 0.5) * 6, vy: -Math.random() * 6, life: 40 + Math.random() * 30, color, s: 2 + Math.random() * 2 })
      const card = cardOf.get(c)
      if (card && !card.broken) touched.add(card)
      onScore(++kills)
      if (levelFor(kills) > level) {
        level = levelFor(kills); glow = GLOW
        for (let i = 0; i < 36; i++) {
          const a = (i / 36) * Math.PI * 2, v = 3 + Math.random() * 3
          bits.push({ x: p.x + SW / 2, y: p.y + SH / 2, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 1, life: 35 + Math.random() * 20, color: i % 2 ? "#7ee05a" : "#ffd43b", s: 3 })
        }
      }
    }

    /** Cards that were just hit: the ones left empty snap off at one top corner and swing from the other. */
    const breakCards = () => {
      for (const card of touched) {
        const seen = card.chars.filter((c) => c.w >= 1), left = seen.filter((c) => c.alive)
        if (left.length > seen.length * EMPTY) continue
        card.broken = true
        for (const c of left) destroy(c, 4)
        const { el } = card, r = el.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight
        const looseRight = p.x + SW / 2 - scrollX > r.left + r.width / 2      // the side he is on gives way
        const dir = looseRight ? 1 : -1, x = (looseRight ? r.right : r.left) + scrollX, y = r.top + top()
        Object.assign(el.style, { transition: "none", transformOrigin: looseRight ? "0 0" : "100% 0", clipPath: torn(w, h, looseRight), pointerEvents: "none", opacity: "0.8" })
        broken.push(el)
        swings.push({ el, a: 0, v: dir * 0.004, rest: dir * Math.min(TILT, Math.asin(Math.min(1, SAG / w))) })
        for (let i = 0; i < 26; i++) bits.push({ x: x - dir * Math.random() * 46, y: y + Math.random() * 30, vx: dir * (Math.random() * 5 - 1), vy: -Math.random() * 5, life: 45 + Math.random() * 35, color: i % 3 ? "#3a4250" : "#8b95a5", s: 2 + Math.random() * 4 })
        for (let i = 0; i < 5; i++) smoke.push({ x: x - dir * Math.random() * 50, y: y + 10, vx: (Math.random() - 0.5) * 0.8, life: 0, max: 60 + Math.random() * 40, r: 6 + Math.random() * 5 })
      }
      touched.clear()
      for (let i = swings.length - 1; i >= 0; i--) {
        const s = swings[i]
        s.v = (s.v + (s.rest - s.a) * 0.018) * 0.955; s.a += s.v
        if (Math.abs(s.v) < 1e-5 && Math.abs(s.rest - s.a) < 1e-4) { s.a = s.rest; swings.splice(i, 1) }
        s.el.style.rotate = `${s.a}rad`
      }
    }

    const ignite = (c: Char, heat: number, delay: number) => {
      if (!c.alive || c.burning) return
      c.burning = true
      fires.push({ c, t: -delay, life: 100 + Math.random() * 70, heat })
    }
    /** Letters glow, char, pass the fire on to a neighbour or two, and crumble to ash. */
    const burn = () => {
      for (let i = fires.length - 1; i >= 0; i--) {
        const f = fires[i], c = f.c
        if (!c.alive) { fires.splice(i, 1); continue }                    // shot while burning
        if (++f.t < 0) continue
        const el = c.el.style, k = f.t / f.life
        if (!f.mask) {
          f.mask = flames.mask(c.el)
          el.transition = "color .5s"; el.color = "#ffc069"
        } else if (k > 0.45 && k - 1 / f.life <= 0.45) {
          el.transition = "color .7s"; el.color = "#2a1712"
        }
        const x = c.x + c.w / 2, y = c.y + c.h / 2
        // c.y sits 18% down the letter's line box, see measure()
        flames.burn(f.mask, c.x - scrollX, c.y - (c.h / 0.7) * 0.18 - Math.round(cam), Math.min(1, 0.35 + f.t / 25, (1 - k) * 2.6))
        if (Math.random() < 0.035) embers.push({ x: x + (Math.random() - 0.5) * c.w, y, vx: (Math.random() - 0.5) * 0.8, life: 0, max: 35 + Math.random() * 50, r: 0.6 + Math.random() * 0.9 })
        if (Math.random() < 0.02 + k * 0.03) smoke.push({ x, y: c.y - 14, vx: (Math.random() - 0.3) * 0.5, life: 0, max: 80 + Math.random() * 60, r: 5 + Math.random() * 5 })
        if (f.heat > 0 && Math.random() < 0.02) {
          const reach = REACH + c.h / 2, close: Char[] = []
          for (let k = Math.floor((y - reach) / ROW); k <= Math.floor((y + reach) / ROW); k++) for (const n of rows.get(k) ?? []) if (n.alive && !n.burning && distTo(n, x, y) <= reach) close.push(n)
          if (close.length) ignite(close[Math.floor(Math.random() * close.length)], f.heat - 1, 0)
        }
        if (f.t >= f.life) { fires.splice(i, 1); destroy(c, 4, "#4d4642") }
      }
    }
    /** Rocket impact: destroy every letter within BLAST of the point and set fire to some of those just outside it. */
    const explode = (x: number, y: number) => {
      blasts.push({ x, y, t: 0 })
      for (let k = Math.floor((y - SCORCH) / ROW); k <= Math.floor((y + SCORCH) / ROW); k++) for (const c of rows.get(k) ?? []) {
        if (!c.alive) continue
        const d = distTo(c, x, y), far = (d - BLAST) / (SCORCH - BLAST)       // 0 at the edge of the blast, 1 where the heat ends
        if (far <= 0) destroy(c, 5)
        else if (far < 1 && Math.random() < 0.7 * (1 - far)) ignite(c, HEAT, 5 + far * 45)
      }
      for (let i = 0; i < 24; i++) {
        const a = Math.random() * Math.PI * 2, v = 2 + Math.random() * 6
        bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 20 + Math.random() * 20, color: i % 2 ? "#ff922b" : "#ffd43b", s: 3, g: 0.1 })
      }
    }

    const down = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      e.stopImmediatePropagation()                   // the site's own shortcuts stay quiet
      const k = e.key.toLowerCase()
      if (k === "escape") return onExit()
      if (["arrowleft", "arrowright", "arrowup", "arrowdown", " ", "a", "d", "w", "s", "j", "x", "shift"].includes(k)) e.preventDefault()
      keys.add(k)
      // the arrows alone do it all in mouse mode: laptops freeze the touchpad while a letter key or Space is held
      const arrows = mode === "mouse"
      if (arrows && k === "arrowdown" && p.ground && !e.repeat) p.drop = 12
      if ((k === " " || k === "w" || (arrows && k === "arrowup")) && p.ground) {
        if (keys.has("arrowdown") || keys.has("s")) p.drop = 12          // ↓ + jump: drop through the text
        else { p.vy = -JUMP; p.ground = false }
      }
    }
    // mouse mode: the pointer aims, the left button fires, and clicks don't reach the page (or firing would open links)
    let pointer: { x: number; y: number } | null = null, trigger = false
    const onPointer = (e: PointerEvent) => { pointer = { x: e.clientX, y: e.clientY } }
    const press = (e: PointerEvent) => {
      if (onBar(e)) return
      if (mode === "mouse" && e.button === 0) { onPointer(e); trigger = true }
    }
    const release = () => { trigger = false }
    const swallow = (e: MouseEvent) => { if (mode !== "keyboard" && e.button === 0 && !onBar(e)) { e.preventDefault(); e.stopPropagation() } }
    addEventListener("pointermove", onPointer)
    addEventListener("pointerdown", press, true)
    addEventListener("pointerup", release, true); addEventListener("pointercancel", release); addEventListener("blur", release)
    const CLICKS = ["pointerdown", "pointerup", "mousedown", "mouseup", "click"] as const
    for (const k of CLICKS) addEventListener(k, swallow, true)
    const up = (e: KeyboardEvent) => keys.delete(e.key.toLowerCase())
    addEventListener("keydown", down, true); addEventListener("keyup", up)
    addEventListener("resize", resize)

    let due = 0                                      // when the next frame should run
    const step = (now: number) => {
      raf = requestAnimationFrame(step)
      if (now < due - 2) return                      // a faster screen: wait, or everything would speed up with it
      due = Math.max(due + FRAME, now - FRAME)
      const left = keys.has("arrowleft") || keys.has("a"), right = keys.has("arrowright") || keys.has("d")
      const run = keys.has("shift"), fire = keys.has("j") || keys.has("x") || (trigger && mode === "mouse")
      const aimUp = keys.has("arrowup"), aimDown = keys.has("arrowdown") || keys.has("s"), moving = left !== right
      const keyAim: Aim = mode === "mouse" ? "f" : aimUp ? (moving ? "uf" : "u") : aimDown ? (moving || p.ground ? "df" : "d") : "f"
      const speed = run ? RUN : WALK
      p.vx = left === right ? p.vx * 0.7 : (right ? speed : -speed)
      if (left !== right && !(mode === "mouse" && pointer)) p.face = right ? 1 : -1
      if (p.float) { p.vy = 0; if (left || right || keys.has(" ")) { p.float = false } }
      else p.vy = Math.min(p.vy + G, 16)

      // move + land on the top edge of letters while falling
      const feetBefore = p.y + SH
      p.x = Math.max(0, Math.min(document.documentElement.clientWidth - SW, p.x + p.vx))   // free to roam the whole width, margins included
      p.y += p.vy
      p.ground = false
      if (p.drop > 0) p.drop--
      else if (p.vy >= 0) {
        const feet = p.y + SH, l = p.x + HB.x, r = l + HB.w
        for (let k = Math.floor(feetBefore / ROW) - 1; k <= Math.floor(feet / ROW) + 1; k++) for (const c of rows.get(k) ?? []) {
          if (c.alive && c.x < r && c.x + c.w > l && c.y >= feetBefore - 1 && c.y <= feet) { p.y = c.y - SH; p.vy = 0; p.ground = true; break }
        }
      }
      // the bottom of the last screen is solid ground, also when he drops through text
      const floor = maxScroll() + innerHeight - SH
      if (p.y >= floor) { p.y = floor; p.vy = 0; p.ground = true }

      // camera: keep him between 25% and 60% of the screen height, easing toward that band
      // moving him brings the camera back, and so does a fall: past the lower part of the screen the page goes with him
      const falling = p.vy > 6 && p.y - cam > innerHeight * 0.6 && p.y - cam < innerHeight + 300
      if (free && (left || right || p.vy < 0 || falling) && performance.now() - lookedAt > 250) { free = false; look = null }
      if (free) {
        if (performance.now() - lookedAt > REJOIN) {
          lookedAt = performance.now()
          if (p.y + SH < cam + 60 || p.y > cam + innerHeight) rejoin()      // only if he is out of sight
        }
        if (look !== null) { cam += (look - cam) * 0.3; if (Math.abs(look - cam) < 0.5) { cam = look; look = null } }
      } else {
        const sy = p.y - cam
        const target = sy > innerHeight * 0.6 ? p.y - innerHeight * 0.6 : sy < innerHeight * 0.25 ? p.y - innerHeight * 0.25 : cam
        cam = Math.max(0, Math.min(maxScroll(), cam + (target - cam) * (p.vy > 6 ? 0.25 : 0.12)))
      }
      if (Math.round(cam) !== Math.round(top())) { setByUs = Math.round(cam); (pane ?? window).scrollTo({ top: setByUs, behavior: "instant" as ScrollBehavior }) }

      if (Math.abs(top() - readAt) > innerHeight * 0.4) { read(); measure() }

      // aiming
      const mouseAim = mode === "mouse" && pointer !== null
      let aim = ANGLE[keyAim]
      if (mouseAim && pointer) {
        const x = pointer.x + scrollX - p.x, y = pointer.y + Math.round(cam) - p.y
        if (Math.abs(x - SW / 2) > 4) p.face = x > SW / 2 ? 1 : -1        // small dead zone, so he doesn't flicker when it is right above him
        aim = angleTo(SOLDIERS[skin][level], x, y, p.face)
      }

      // shooting
      if (p.cool > 0) p.cool--
      if (fire && p.cool === 0) {
        const who = SOLDIERS[skin][level], rocket = who.weapon === "rocket"
        p.cool = rocket ? 32 : run ? 6 : 8; p.flash = 3
        const m = muzzle(who, aim, p.face), v = rocket ? ROCKET : BULLET
        for (const off of who.weapon === "spread" ? [0, -Math.PI / 4, Math.PI / 4] : [0]) {
          const a = aim + off
          bullets.push({ x: p.x + m.x, y: p.y + m.y, vx: v * Math.cos(a) * p.face, vy: v * Math.sin(a), life: rocket ? 110 : 70, rocket })
        }
      }
      if (p.flash > 0) p.flash--
      for (let i = bullets.length - 1; i >= 0; i--) {
        const b = bullets[i]
        let hit = false
        for (let s = 0; s < 3 && !hit; s++) {             // sub-steps so fast bullets don't skip thin letters
          b.x += b.vx / 3; b.y += b.vy / 3
          for (const c of near(b.y)) if (c.alive && b.x >= c.x && b.x <= c.x + c.w && b.y >= c.y && b.y <= c.y + c.h) { if (b.rocket) explode(b.x, b.y); else destroy(c); hit = true; break }
        }
        if (b.rocket && !hit) bits.push({ x: b.x - b.vx, y: b.y - b.vy, vx: Math.random() - 0.5, vy: Math.random() - 0.5, life: 22, color: Math.random() < 0.4 ? "#ff922b" : "#868e96", s: 3, g: -0.02 })   // smoke
        if (hit || --b.life <= 0) bullets.splice(i, 1)
      }
      for (let i = bits.length - 1; i >= 0; i--) { const q = bits[i]; q.x += q.vx; q.y += q.vy; q.vy += q.g ?? 0.35; if (--q.life <= 0) bits.splice(i, 1) }

      burn()
      breakCards()

      // draw
      ctx.clearRect(0, 0, innerWidth, innerHeight)
      const ox = scrollX, oy = Math.round(cam)
      for (const q of bits) { ctx.globalAlpha = Math.min(1, q.life / 25); ctx.fillStyle = q.color; ctx.fillRect(q.x - ox, q.y - oy, q.s, q.s) }
      ctx.globalAlpha = 1
      for (let i = smoke.length - 1; i >= 0; i--) {
        const q = smoke[i], t = ++q.life / q.max
        if (t >= 1) { smoke.splice(i, 1); continue }
        q.x += q.vx + Math.sin(q.life * 0.05 + q.r) * 0.25; q.y -= 1.1 - t * 0.5
        const rad = q.r * (1 + t * 3.2)
        ctx.globalAlpha = 0.17 * Math.min(1, t * 6) * (1 - t)
        ctx.drawImage(puff, q.x - ox - rad, q.y - oy - rad, rad * 2, rad * 2)
      }
      ctx.globalAlpha = 1
      for (const e of blasts) if (e.t < 7) flames.ball(e.x - ox, e.y - oy, BLAST * (0.5 + e.t * 0.08), 1.25)
      flames.step(oy)
      flames.draw(ctx)
      ctx.globalCompositeOperation = "lighter"
      for (let i = embers.length - 1; i >= 0; i--) {
        const q = embers[i], t = ++q.life / q.max
        if (t >= 1) { embers.splice(i, 1); continue }
        q.x += q.vx + Math.sin(q.life * 0.16 + q.r * 9) * 0.6; q.y -= 1.7 - t * 0.7
        const x = q.x - ox, y = q.y - oy, a = (1 - t) * (0.7 + 0.3 * Math.sin(q.life * 0.9))
        ctx.fillStyle = "#ff5a0a"; ctx.globalAlpha = a * 0.25; ctx.beginPath(); ctx.arc(x, y, q.r * 3, 0, Math.PI * 2); ctx.fill()
        ctx.fillStyle = t < 0.4 ? "#ffd98a" : "#ff8a2b"; ctx.globalAlpha = a; ctx.beginPath(); ctx.arc(x, y, q.r, 0, Math.PI * 2); ctx.fill()
      }
      ctx.globalCompositeOperation = "source-over"
      ctx.globalAlpha = 1
      for (let i = blasts.length - 1; i >= 0; i--) {
        const e = blasts[i], t = ++e.t / 10, rad = BLAST * (1 - (1 - t) ** 3)
        if (t >= 1) { blasts.splice(i, 1); continue }
        const x = e.x - ox, y = e.y - oy, fire = ctx.createRadialGradient(x, y, 0, x, y, rad)
        fire.addColorStop(0, "#fff8db"); fire.addColorStop(0.35, "#ffd43b"); fire.addColorStop(0.75, "#f76707"); fire.addColorStop(1, "rgba(247,103,7,0)")
        ctx.globalAlpha = (1 - t) * 0.8; ctx.fillStyle = fire
        ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill()
      }
      ctx.globalAlpha = 1
      for (const b of bullets) {
        if (b.rocket) {
          ctx.save(); ctx.shadowBlur = 0; ctx.translate(b.x - ox, b.y - oy); ctx.rotate(Math.atan2(b.vy, b.vx))
          ctx.fillStyle = "#ff922b"; ctx.beginPath(); ctx.moveTo(-8, -3); ctx.lineTo(-15 - Math.random() * 5, 0); ctx.lineTo(-8, 3); ctx.fill()   // flame
          ctx.fillStyle = "#adb5bd"; ctx.fillRect(-8, -3, 12, 6)
          ctx.fillStyle = "#5c636a"; ctx.fillRect(-9, -5, 4, 10)
          ctx.fillStyle = "#7ee05a"; ctx.beginPath(); ctx.moveTo(4, -3); ctx.lineTo(10, 0); ctx.lineTo(4, 3); ctx.fill()
          ctx.restore()
          continue
        }
        ctx.fillStyle = "#ffd43b"; ctx.shadowColor = "#ffd43b"; ctx.shadowBlur = 8
        ctx.beginPath(); ctx.arc(b.x - ox, b.y - oy, 3, 0, Math.PI * 2); ctx.fill()
      }
      ctx.shadowBlur = 0
      p.t += Math.abs(p.vx) > 0.5 ? (run ? 0.3 : 0.18) : 0
      if (glow > 0) {
        const t = 1 - --glow / GLOW                       // 0 -> 1
        ctx.globalAlpha = 1 - t; ctx.strokeStyle = "#7ee05a"; ctx.lineWidth = 3
        ctx.beginPath(); ctx.arc(p.x - ox + SW / 2, p.y - oy + SH / 2, 20 + t * 60, 0, Math.PI * 2); ctx.stroke()
        ctx.globalAlpha = 1
      }
      drawSprite(ctx, SOLDIERS[skin][level], sheets[skin][level], p.x - ox, p.y - oy, { stride: p.t * 1.4, air: !p.ground, moving: Math.abs(p.vx) > 0.5, face: p.face, aim, flash: p.flash > 0 })
    }
    raf = requestAnimationFrame(step)

    return {
      setSkin(s: Skin) { skin = s },
      setMode(m: Mode) { mode = m; root.style.cursor = m === "mouse" ? "crosshair" : oldCursor },
      stop() {
        cancelAnimationFrame(raf)
        removeEventListener("pointermove", onPointer); removeEventListener("pointerdown", press, true)
        removeEventListener("pointerup", release, true); removeEventListener("pointercancel", release); removeEventListener("blur", release)
        for (const k of CLICKS) removeEventListener(k, swallow, true)
        removeEventListener("keydown", down, true); removeEventListener("keyup", up); removeEventListener("resize", resize); removeEventListener("scroll", onScroll, true); removeEventListener("wheel", onWheel)
        for (const el of broken) for (const k of ["transition", "transform-origin", "clip-path", "pointer-events", "opacity", "rotate"]) el.style.removeProperty(k)
        root.style.cursor = oldCursor
        putBack()
      },
    }
}
