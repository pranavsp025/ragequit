import { createBar } from "../game/bar"
import { play } from "../game/game"

// Injected on every click of the icon: starts the game, or ends the one that is running.
export default defineUnlistedScript(() => {
  const w = window as unknown as { __ragequit?: () => void }
  if (w.__ragequit) return w.__ragequit()
  const exit = () => { game.stop(); bar.host.remove(); delete w.__ragequit }
  const bar = createBar((m) => game.setMode(m), exit)
  const game = play(bar.canvas, { onScore: bar.score, onExit: exit, onBar: (e) => e.target === bar.host })
  w.__ragequit = exit
})
