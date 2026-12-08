import { type ReactNode, useLayoutEffect, useRef } from "react"
import { botGone, freshBots } from "./bots.ts"
import type { AppModel } from "./model.ts"
import { useSelector } from "./store.ts"
import { reducedMotion } from "./ui.ts"
import { ARRIVE_OUT, ARRIVE_OUT_MS, Arrive } from "./ui/motion.tsx"

export function BotArrival({ model, taskId, children }: { model: AppModel; taskId: string; children: ReactNode }) {
  const fresh = useSelector(freshBots, (ids) => ids.has(taskId))
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    return () => {
      if (!el?.parentNode || reducedMotion() || !botGone(model, taskId)) return
      const ghost = document.createElement("div")
      ghost.className = ARRIVE_OUT
      ghost.inert = true
      ghost.setAttribute("aria-hidden", "true")
      const inner = ghost.appendChild(document.createElement("div"))
      inner.className = "min-h-0 overflow-hidden"
      for (const node of el.firstElementChild?.children ?? []) inner.append(node.cloneNode(true))
      el.parentNode.insertBefore(ghost, el)
      window.setTimeout(() => ghost.remove(), ARRIVE_OUT_MS + 60)
    }
  }, [model, taskId])
  return (
    <Arrive fresh={fresh} ref={ref}>
      {children}
    </Arrive>
  )
}
