import { FIRST_SKIN, levelFor, SOLDIERS, type Mode, type Skin } from "./game"

/** What the page is being used for. */
export type Tool = "destroy" | "gravity"

const CSS = `
:host { all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none }
canvas { position: absolute; left: 0; top: 0; z-index: 1 }       /* over the bar, or it would hide him at the bottom of the page */
.bar { position: absolute; left: 50%; bottom: 14px; translate: -50%; display: flex; align-items: center; gap: 14px; padding: 7px 8px; border-radius: 99px;
  border: 1px solid #2c3440; background: #0f141bf2; color: #9aa5b4; font: 11px/1.3 ui-monospace, Menlo, Consolas, monospace; white-space: nowrap; pointer-events: auto; cursor: default; box-shadow: 0 8px 30px #0008 }
.who { width: 150px } .who div { display: flex; justify-content: space-between } b { color: #fff } i { font-style: normal; color: #7ee05a }
.track { height: 4px; margin-top: 5px; border-radius: 9px; background: #2c3440; overflow: hidden } .fill { height: 100%; background: #7ee05a; transition: width .2s }
button { font: inherit; color: #dfe5ec; background: none; border: 1px solid #2c3440; border-radius: 99px; padding: 5px 11px; cursor: pointer }
.face { width: 34px; height: 34px; padding: 0; flex: none; overflow: hidden; background: #1c2430; border-color: #7ee05a88 } .face canvas { position: static; display: block; width: 32px; height: 32px }
button:hover { border-color: #7ee05a } button[aria-pressed=true] { background: #7ee05a; color: #0b0f14 }
.group { display: flex; border: 1px solid #2c3440; border-radius: 99px; padding: 2px } .group button { border-color: transparent; padding: 4px 10px }
.bar:not([data-tool=destroy]) .destroy { display: none }
@media (max-width: 1100px) { .keys { display: none } }`

const KEYS: Record<Mode | "gravity", string> = {
  gravity: "drag to throw · G flips gravity",
  mouse: "← → move · shift run · ↑ jump · ↓ drop · hold click to fire",
  keyboard: "← → move · shift run · space jump · J fire · ↑ ↓ aim · ↓+space drop",
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, ...kids: (Node | string)[]) {
  const e = document.createElement(tag); e.className = cls; e.append(...kids)
  return e
}

/** The canvas and the bar live in a shadow root, so the site's styles and these never mix. */
export function createBar(onTool: (t: Tool) => void, onMode: (m: Mode) => void, onSkin: (s: Skin) => void, onExit: () => void) {
  const host = document.createElement("rq-game"), root = host.attachShadow({ mode: "closed" })
  const style = document.createElement("style"); style.textContent = CSS
  const canvas = document.createElement("canvas"), name = make("b", ""), count = make("i", ""), fill = make("div", "fill"), keys = make("span", "keys")
  const modes = (["keyboard", "mouse"] as const).map((m) => { const b = make("button", "", m); b.onclick = () => setMode(m); return [m, b] as const })
  const tools = (["destroy", "gravity"] as const).map((t) => { const b = make("button", "", t); b.onclick = () => onTool(t); return [t, b] as const })
  const exit = make("button", "", "exit · esc"); exit.onclick = onExit
  let skin: Skin = FIRST_SKIN, level = 0
  const portrait = document.createElement("canvas"); portrait.width = portrait.height = 64
  /** His head, cut out of his sheet. */
  const drawFace = () => {
    const img = new Image()
    img.onload = () => { const c = portrait.getContext("2d")!; c.clearRect(0, 0, 64, 64); c.drawImage(img, 20, 0, 136, 136, 2, 6, 60, 60) }
    img.src = SOLDIERS[skin][level].url
  }
  const face = make("button", "face destroy", portrait)
  face.title = "Switch character"; face.setAttribute("aria-label", "Switch character")
  face.onclick = () => { skin = skin === "nightops" ? "classic" : "nightops"; drawFace(); onSkin(skin) }
  const bar = make("div", "bar", make("div", "group", ...tools.map(([, b]) => b)), face, make("div", "who destroy", make("div", "", name, count), make("div", "track", fill)), keys, make("div", "group destroy", ...modes.map(([, b]) => b)), exit)
  bar.onmousedown = (e) => e.preventDefault()       // no focus, or Space would press the button again
  root.append(style, canvas, bar)
  // a clear sheet over the page: embedded frames would swallow the pointer, and links would open their previews
  const shield = document.createElement("rq-shield")
  shield.style.cssText = "all: initial; position: fixed; inset: 0; z-index: 2147483646; cursor: crosshair"
  document.documentElement.append(shield, host)

  const show = (m: Mode) => { shield.style.display = m === "mouse" ? "block" : "none"; keys.textContent = KEYS[m]; for (const [k, b] of modes) b.setAttribute("aria-pressed", String(k === m)) }
  const setMode = (m: Mode) => { show(m); onMode(m) }
  const score = (n: number) => {
    const at = levelFor(n), who = SOLDIERS[skin][at], next = SOLDIERS[skin][at + 1]
    if (at !== level) { level = at; drawFace() }
    name.textContent = who.name; count.textContent = next ? `${n} / ${next.at}` : `${n} · max`
    fill.style.width = `${next ? ((n - who.at) / (next.at - who.at)) * 100 : 100}%`
  }
  /** The bar for another tool. */
  const setTool = (t: Tool) => {
    bar.dataset.tool = t
    for (const [k, b] of tools) b.setAttribute("aria-pressed", String(k === t))
    show("mouse"); score(0)
    canvas.width = 0                                 // wipe what the game last drew
    if (t !== "destroy") { shield.style.display = "none"; keys.textContent = KEYS[t] }
  }
  drawFace()
  return { host, canvas, score, setTool, skin: () => skin, remove: () => { host.remove(); shield.remove() } }
}
