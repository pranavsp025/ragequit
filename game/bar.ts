import { levelFor, SOLDIERS, type Mode } from "./game"

const CSS = `
:host { all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none }
canvas { position: absolute; left: 0; top: 0 }
.bar { position: absolute; left: 50%; bottom: 14px; translate: -50%; display: flex; align-items: center; gap: 14px; padding: 7px 8px 7px 16px; border-radius: 99px;
  border: 1px solid #2c3440; background: #0f141bf2; color: #9aa5b4; font: 11px/1.3 ui-monospace, Menlo, Consolas, monospace; white-space: nowrap; pointer-events: auto; cursor: default; box-shadow: 0 8px 30px #0008 }
.who { width: 150px } .who div { display: flex; justify-content: space-between } b { color: #fff } i { font-style: normal; color: #7ee05a }
.track { height: 4px; margin-top: 5px; border-radius: 9px; background: #2c3440; overflow: hidden } .fill { height: 100%; background: #7ee05a; transition: width .2s }
button { font: inherit; color: #dfe5ec; background: none; border: 1px solid #2c3440; border-radius: 99px; padding: 5px 11px; cursor: pointer }
button:hover { border-color: #7ee05a } button[aria-pressed=true] { background: #7ee05a; color: #0b0f14 }
@media (max-width: 860px) { .keys { display: none } }`

const KEYS: Record<Mode, string> = {
  mouse: "A D move · shift run · space jump · click fire · S+space drop",
  keyboard: "← → move · shift run · space jump · J fire · ↑ ↓ aim · ↓+space drop",
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, ...kids: (Node | string)[]) {
  const e = document.createElement(tag); e.className = cls; e.append(...kids)
  return e
}

/** The canvas and the bar live in a shadow root, so the site's styles and these never mix. */
export function createBar(onMode: (m: Mode) => void, onExit: () => void) {
  const host = document.createElement("rq-game"), root = host.attachShadow({ mode: "closed" })
  const style = document.createElement("style"); style.textContent = CSS
  const canvas = document.createElement("canvas"), name = make("b", ""), count = make("i", ""), fill = make("div", "fill"), keys = make("span", "keys")
  const modes = (["keyboard", "mouse"] as const).map((m) => { const b = make("button", "", m); b.onclick = () => setMode(m); return [m, b] as const })
  const exit = make("button", "", "exit · esc"); exit.onclick = onExit
  const bar = make("div", "bar", make("div", "who", make("div", "", name, count), make("div", "track", fill)), keys, ...modes.map(([, b]) => b), exit)
  bar.onmousedown = (e) => e.preventDefault()       // no focus, or Space would press the button again
  root.append(style, canvas, bar)
  document.documentElement.append(host)

  const show = (m: Mode) => { keys.textContent = KEYS[m]; for (const [k, b] of modes) b.setAttribute("aria-pressed", String(k === m)) }
  const setMode = (m: Mode) => { show(m); onMode(m) }
  const score = (n: number) => {
    const at = levelFor(n), who = SOLDIERS[at], next = SOLDIERS[at + 1]
    name.textContent = who.name; count.textContent = next ? `${n} / ${next.at}` : `${n} · max`
    fill.style.width = `${next ? ((n - who.at) / (next.at - who.at)) * 100 : 100}%`
  }
  show("mouse"); score(0)
  return { host, canvas, score }
}
