import { Bodies, Body, Composite, Constraint, Engine, Query, type Body as Piece } from "matter-js"

const MOST = 250;                                    // pieces, so a huge page stays smooth
const SOLID = "img,picture,svg,video,canvas,button,input,select,textarea,iframe,hr"
const SKIP = "script,style,noscript,template,br,option"
const CLEAR = /^(transparent|rgba\(.*, 0\))$/

/** Splits what is on screen into pieces: pictures, controls, small boxes and blocks of text. */
function pieces(): HTMLElement[] {
  const out: HTMLElement[] = []
  const visit = (e: Element) => {
    if (out.length >= MOST || e.matches(SKIP)) return
    const cs = getComputedStyle(e), r = e.getBoundingClientRect()
    if (cs.display === "none") return
    const inView = r.width > 5 && r.height > 5 && r.top + r.height / 2 > 0 && r.top + r.height / 2 < innerHeight && r.left + r.width / 2 > 0 && r.left + r.width / 2 < innerWidth
    const text = [...e.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.nodeValue!.trim())
    const box = r.width < 340 && r.height < 280 && (!CLEAR.test(cs.backgroundColor) || parseFloat(cs.borderTopWidth) > 0)
    if (e !== document.body && cs.display !== "contents" && r.height < innerHeight * 0.8 && (e.matches(SOLID) || text || (box && e.childElementCount > 0))) {
      if (inView && e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) out.push(e as HTMLElement)
      return
    }
    for (const c of e.children) visit(c)
  }
  visit(document.body)
  return out
}

/** Drops the page. Returns a function that puts everything back and tells you when it is done. */
export function drop(onEscape: () => void) {
  const undo: (() => void)[] = []
  /** Set styles and remember what was there. */
  const style = (e: HTMLElement | SVGElement, css: Record<string, string>) => {
    const old = Object.keys(css).map((k) => [k, e.style.getPropertyValue(k), e.style.getPropertyPriority(k)])
    for (const k in css) e.style.setProperty(k, css[k], "important")
    undo.push(() => { for (const [k, v, prio] of old) if (v) e.style.setProperty(k, v, prio); else e.style.removeProperty(k); if (!e.getAttribute("style")) e.removeAttribute("style") })
  }

  const found = pieces(), freed = new Set<Element>()
  for (const e of found) {
    if (getComputedStyle(e).display === "inline" && !e.matches(SOLID)) style(e, { display: "inline-block" })      // inline text can't be turned
    // a parent that cuts off its overflow would make pieces vanish as they leave it
    for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) {
      if (freed.has(a)) break
      freed.add(a)
      if (/hidden|clip/.test(getComputedStyle(a).overflow) && a.scrollHeight <= a.clientHeight + 2 && a.scrollWidth <= a.clientWidth + 2) style(a, { overflow: "visible" })
    }
  }

  const engine = Engine.create({ positionIterations: 8 }), world = engine.world
  const w = innerWidth, h = innerHeight, T = 600
  const wall = { isStatic: true, friction: 0.6 }
  Composite.add(world, [
    Bodies.rectangle(w / 2, h + T / 2, w + 2 * T, T, wall), Bodies.rectangle(w / 2, -T / 2, w + 2 * T, T, wall),
    Bodies.rectangle(-T / 2, h / 2, T, h * 4, wall), Bodies.rectangle(w + T / 2, h / 2, T, h * 4, wall),
  ])
  const items = found.map((el) => {
    const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2
    const body = Bodies.rectangle(x, y, Math.max(4, r.width - 1), Math.max(4, r.height - 1), { restitution: 0.25, friction: 0.4, density: 0.001, angle: (Math.random() - 0.5) * 0.02 })
    return { el, body, x, y, at: Math.random() * 350 + (1 - y / h) * 450, loose: false }       // the bottom lets go first
  })
  for (const { el } of items) style(el, { transition: "none", animation: "none", "transform-origin": "50% 50%", translate: "0px 0px", rotate: "0rad", "will-change": "translate, rotate" })

  // a clear sheet on top takes the pointer, so links don't open while things are thrown around
  const host = document.createElement("butter-fingers")
  host.style.cssText = "all: initial; position: fixed; inset: 0; z-index: 2147483646; cursor: grab; touch-action: none; user-select: none"
  document.documentElement.append(host)

  let hold: Constraint | null = null
  const grab = (e: PointerEvent) => {
    const at = { x: e.clientX, y: e.clientY }, body: Piece | undefined = Query.point(items.filter((i) => i.loose).map((i) => i.body), at).at(-1)
    if (!body) return
    hold = Constraint.create({ pointA: at, bodyB: body, pointB: { x: at.x - body.position.x, y: at.y - body.position.y }, length: 0.01, stiffness: 0.12, damping: 0.1 })
    Composite.add(world, hold); host.setPointerCapture(e.pointerId); host.style.cursor = "grabbing"
  }
  const drag = (e: PointerEvent) => { if (hold) hold.pointA = { x: e.clientX, y: e.clientY } }
  const letGo = () => { if (hold) Composite.remove(world, hold); hold = null; host.style.cursor = "grab" }
  host.addEventListener("pointerdown", grab); host.addEventListener("pointermove", drag)
  host.addEventListener("pointerup", letGo); host.addEventListener("pointercancel", letGo)

  const still = (e: Event) => { if (!(e as WheelEvent).ctrlKey) e.preventDefault() }              // the walls are the edges of this view
  const key = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    e.preventDefault(); e.stopImmediatePropagation()
    if (e.key === "Escape") onEscape()
    if (e.key.toLowerCase() === "g" && !e.repeat) engine.gravity.y *= -1
  }
  addEventListener("wheel", still, { passive: false }); addEventListener("keydown", key, true)

  const began = performance.now()
  let raf = 0, last = began, owed = 0
  const step = (now: number) => {
    raf = requestAnimationFrame(step)
    for (const i of items) if (!i.loose && now - began > i.at) { i.loose = true; Composite.add(world, i.body) }
    owed = Math.min(owed + now - last, 50); last = now
    for (; owed >= 1000 / 60; owed -= 1000 / 60) Engine.update(engine, 1000 / 60)
    for (const { el, body, x, y, loose } of items) {
      if (!loose) continue
      const v = body.velocity, speed = Math.hypot(v.x, v.y)
      if (speed > 60) Body.setVelocity(body, { x: (v.x / speed) * 60, y: (v.y / speed) * 60 })     // or a hard throw goes through a wall
      el.style.setProperty("translate", `${body.position.x - x}px ${body.position.y - y}px`, "important")
      el.style.setProperty("rotate", `${body.angle}rad`, "important")
    }
  }
  raf = requestAnimationFrame(step)

  let over = false
  return (onEnd: () => void) => {
    if (over) return
    over = true
    cancelAnimationFrame(raf); removeEventListener("wheel", still); removeEventListener("keydown", key, true); host.remove()
    for (const { el, body } of items) {               // everything glides home, the short way round
      el.style.setProperty("rotate", `${Math.atan2(Math.sin(body.angle), Math.cos(body.angle))}rad`, "important")
      void el.getBoundingClientRect()
      el.style.setProperty("transition", "translate .55s cubic-bezier(.3,1.2,.5,1), rotate .55s ease-out", "important")
      el.style.setProperty("translate", "0px 0px", "important"); el.style.setProperty("rotate", "0rad", "important")
    }
    setTimeout(() => { for (const f of undo.reverse()) f(); onEnd() }, 600)
  }
}
