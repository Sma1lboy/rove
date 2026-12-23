import type { BoxRenderable, ScrollBoxRenderable } from "@opentui/core"
import { useEffect, useRef } from "react"
import { useLatest } from "./use-latest"

export type CursorFollow<K> = {
  scrollRef: (r: ScrollBoxRenderable | null) => (() => void) | undefined
  rowRef: (key: K) => (r: BoxRenderable | null) => (() => void) | undefined
}

export function useCursorFollow<K>(cursor: K): CursorFollow<K> {
  const scrolls = useRef<Set<ScrollBoxRenderable>>(new Set())
  const rows = useRef<Map<K, BoxRenderable>>(new Map())

  const reveal = useLatest(() => {
    const el = rows.current.get(cursor)
    if (!el) return
    for (const scroll of scrolls.current) {
      if (scroll.viewport.height > 0) scroll.scrollChildIntoView(el.id)
    }
  })
  // biome-ignore lint/correctness/useExhaustiveDependencies: a moved cursor is the trigger
  useEffect(() => reveal.current(), [cursor])

  return {
    scrollRef: (r) => {
      if (!r) return undefined
      scrolls.current.add(r)
      const onResize = () => reveal.current()
      r.on("resize", onResize)
      return () => {
        r.off("resize", onResize)
        scrolls.current.delete(r)
      }
    },
    rowRef: (key) => (r) => {
      if (!r) return undefined
      rows.current.set(key, r)
      return () => {
        if (rows.current.get(key) === r) rows.current.delete(key)
      }
    },
  }
}
