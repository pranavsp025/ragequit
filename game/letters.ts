/** Finds the page's text and boxes, and splits text into one element per letter. */

export type Letter = { el: HTMLElement; color: string; card: HTMLElement | null; clips: Element[] }
type Info = { skip: boolean; card: HTMLElement | null; clips: Element[]; bg: string }

const SKIP = "script,style,noscript,textarea,input,select,svg,math,canvas,iframe,template,[contenteditable],rq-word,rq-game"
const CLEAR = /^(transparent|rgba\(.*, 0\))$/
let swaps: { word: HTMLElement; node: Text; text: string }[] = []

/** The panel that scrolls when the page itself doesn't, if there is one. */
export function findPane(): HTMLElement | null {
  if (document.documentElement.scrollHeight > innerHeight + 5) return null
  let best: HTMLElement | null = null, size = innerWidth * innerHeight * 0.3
  for (const e of document.querySelectorAll<HTMLElement>("body, body *")) {
    if (e.scrollHeight < e.clientHeight + 50 || e.clientWidth * e.clientHeight <= size) continue
    if (/auto|scroll|overlay/.test(getComputedStyle(e).overflowY)) { best = e; size = e.clientWidth * e.clientHeight }
  }
  return best
}

/** What an element means for the text in it, worked out once from the outside in. */
function reader(pane: HTMLElement | null) {
  const known = new Map<Element, Info>(), scrolls = pane !== null || document.documentElement.scrollHeight > innerHeight + 5
  return function info(e: Element): Info {
    const old = known.get(e)
    if (old) return old
    const cs = getComputedStyle(e)
    if (e === document.body || !e.parentElement) return { skip: false, card: null, clips: [], bg: cs.backgroundColor }
    const inside = !pane || (e !== pane && pane.contains(e))       // the frame around the panel neither clips nor pins it
    const up = info(e.parentElement), r = e.getBoundingClientRect(), bg = CLEAR.test(cs.backgroundColor) ? up.bg : cs.backgroundColor
    const sides = [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth].filter((w) => parseFloat(w) > 0).length
    // a box you can see: an outline, a shadow or its own background, and neither tiny nor page-sized
    const box = (sides > 2 || cs.boxShadow !== "none" || bg !== up.bg) && !/^(inline$|table-)/.test(cs.display)
      && r.width > 110 && r.height > 45 && r.width < innerWidth * 0.9 && r.height < innerHeight * 0.9
    const out: Info = {
      bg,
      // stuck to the screen while the page scrolls under it, so it can't be part of the level
      skip: up.skip || (scrolls && inside && /fixed|sticky/.test(cs.position)),
      card: box ? e as HTMLElement : up.card,
      clips: cs.overflow === "visible" || !inside ? up.clips : [...up.clips, e],
    }
    known.set(e, out)
    return out
  }
}

/** Splits the text within about a screen of the view that isn't split yet. */
export function lettersNear(pane: HTMLElement | null): Letter[] {
  const info = reader(pane), range = document.createRange(), found: { node: Text; at: Info; color: string }[] = [], out: Letter[] = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => n instanceof Element ? (n.matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP) : n.nodeValue!.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP,
  })
  while (walker.nextNode()) {
    const node = walker.currentNode as Text, parent = node.parentElement!
    if (pane && !pane.contains(parent)) continue
    range.selectNodeContents(node)
    const r = range.getBoundingClientRect()
    if (!r.width || r.bottom < -innerHeight || r.top > innerHeight * 2) continue
    if (!parent.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    const at = info(parent)
    if (!at.skip) found.push({ node, at, color: getComputedStyle(parent).color })
  }
  for (const { node, at, color } of found) {
    const word = document.createElement("rq-word"), text = node.nodeValue!
    for (const ch of text) {
      if (/\s/.test(ch)) { word.append(ch); continue }
      const el = document.createElement("rq-letter")
      el.textContent = ch
      word.append(el); out.push({ el, color, card: at.card, clips: at.clips })
    }
    // the site's own text node stays in place, only empty: frameworks like React break if it is taken away
    node.before(word); node.nodeValue = ""
    swaps.push({ word, node, text })
  }
  return out
}

export function putBack() {
  for (const { word, node, text } of swaps) { word.remove(); if (!node.nodeValue) node.nodeValue = text }
  swaps = []
}
