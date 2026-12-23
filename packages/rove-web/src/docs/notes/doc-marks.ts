import { type RefObject, useEffect } from "react"
import type { NotePlace } from "./doc-notes.ts"

const NAME = "doc-note"
const marked = new Map<HTMLElement, readonly Range[]>()

function paint(host: HTMLElement, ranges: readonly Range[]): void {
  if (typeof Highlight === "undefined" || !CSS.highlights) return
  if (ranges.length > 0) marked.set(host, ranges)
  else marked.delete(host)
  if (marked.size > 0) CSS.highlights.set(NAME, new Highlight(...[...marked.values()].flat()))
  else CSS.highlights.delete(NAME)
}

export function rangeOf(host: HTMLElement, { from, to, text }: NotePlace): Range | null {
  const spots: { node: Text; at: number }[] = []
  let words = ""
  const blocks = [...host.querySelectorAll<HTMLElement>("[data-lines]")].filter((el) => {
    const [first = 0, last = first] = (el.dataset.lines ?? "").split("-").map(Number)
    return first <= to && last >= from
  })
  const seen = new Set<Node>()
  for (const block of blocks) {
    const walk = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
    for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null) {
      if (seen.has(node) || !blocks.includes(node.parentElement?.closest("[data-lines]") as HTMLElement)) continue
      seen.add(node)
      for (let at = 0; at < node.length; at++) {
        const char = node.data[at] as string
        if (/\s/.test(char)) continue
        words += char
        spots.push({ node, at })
      }
    }
  }
  const want = text.replace(/\s+/g, "")
  const found = want ? words.indexOf(want) : -1
  const start = spots[Math.max(found, 0)]
  const end = found < 0 ? spots.at(-1) : spots[found + want.length - 1]
  if (!start || !end) return null
  const range = document.createRange()
  range.setStart(start.node, start.at)
  range.setEnd(end.node, Math.min(end.at + 1, end.node.length))
  return range
}

export function useMarks(host: RefObject<HTMLElement | null>, places: readonly NotePlace[]): void {
  useEffect(() => {
    const el = host.current
    if (!el || places.length === 0) return
    let frame = 0
    const draw = () => {
      frame = 0
      paint(
        el,
        places.flatMap((place) => rangeOf(el, place) ?? []),
      )
    }
    draw()
    const changes = new MutationObserver(() => {
      frame ||= requestAnimationFrame(draw)
    })
    changes.observe(el, { childList: true, subtree: true, characterData: true })
    return () => {
      changes.disconnect()
      cancelAnimationFrame(frame)
      paint(el, [])
    }
  }, [host, places])
}
