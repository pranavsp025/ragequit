import { createBar, type Tool } from "../game/bar"
import { drop } from "../game/drop"
import { play } from "../game/game"

// Injected on every click of the icon: starts the game, or ends what is running.
export default defineUnlistedScript(() => {
  const w = window as unknown as { __ragequit?: () => void }
  if (w.__ragequit) return w.__ragequit()

  let tool: Tool | null = null, busy = false
  let game: ReturnType<typeof play> | null = null
  /** Puts the page back, then calls done. */
  let stop: (done: () => void) => void = (done) => done()

  const start = (t: Tool) => {
    tool = t
    bar.setTool(t)
    if (t === "destroy") {
      const g = game = play(bar.canvas, bar.skin(), { onScore: bar.score, onExit: exit, onBar: (e) => e.target === bar.host })
      stop = (done) => { g.stop(); game = null; done() }
    } else stop = drop(exit)
  }
  /** One at a time: gravity needs a moment to put everything back. */
  const leave = (then: () => void) => {
    if (busy) return
    busy = true
    stop(() => { busy = false; then() })
  }
  const exit = () => leave(() => { bar.remove(); delete w.__ragequit })
  const bar = createBar((t) => { if (t !== tool) leave(() => start(t)) }, (m) => game?.setMode(m), (s) => game?.setSkin(s), exit)
  w.__ragequit = exit
  start("destroy")
})
