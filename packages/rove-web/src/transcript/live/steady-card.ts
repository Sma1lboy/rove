import { type RefObject, useEffect, useLayoutEffect, useRef } from "react"

const GAP_MS = 1_000
let left = { steps: "", room: 0, at: 0 }

export function useSteadyCard(steps: string | undefined, question: string): RefObject<HTMLElement | null> {
  const card = useRef<HTMLElement>(null)
  const kept = useRef({ steps, room: 0 })
  // biome-ignore lint/correctness/useExhaustiveDependencies: the next question of the same card is the cue
  useLayoutEffect(() => {
    const el = card.current
    const first = el?.querySelector("[data-menu-option]")
    if (!el || !first) return
    const back = left.steps === steps && Date.now() - left.at < GAP_MS ? left.room : 0
    const before = steps === undefined ? 0 : kept.current.steps === steps ? Math.max(kept.current.room, back) : back
    const room = el.getBoundingClientRect().bottom - first.getBoundingClientRect().top
    kept.current = { steps, room: Math.max(before, room) }
    el.style.marginBottom = before > room ? `${before - room}px` : ""
  }, [steps, question])
  useEffect(
    () => () => {
      const { steps: was, room } = kept.current
      if (was !== undefined) left = { steps: was, room, at: Date.now() }
    },
    [],
  )
  return card
}
