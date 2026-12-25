import { useLayoutEffect, useRef, useState } from "react"
import { cn } from "./cn"
import { type DotLook, STEP_MS, dotLevels, dotsMove } from "./status-dots-levels"

const GENTLE = 3
const DONE_FLOOR = 0.4
const NINE = [0, 1, 2, 3, 4, 5, 6, 7, 8] as const
const TONE: Readonly<Record<DotLook, string>> = {
  working: "text-info",
  waiting: "text-warning",
  paused: "text-muted-foreground",
  error: "text-destructive",
  done: "text-success",
  idle: "text-muted-foreground",
}

interface Mark {
  readonly el: HTMLElement
  readonly look: DotLook
  readonly step: number
  readonly held: number
}

const marks = new Set<Mark>()
let timer: number | undefined

function paint(mark: Mark, step: number): boolean {
  const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches
  const settledAt = Number.POSITIVE_INFINITY
  const held = mark.held + step - mark.step
  const moving = dotsMove(mark.look, reduced ? settledAt : held)
  const levels = dotLevels(mark.look, step, reduced ? settledAt : held, reduced ? GENTLE : 1)
  levels.forEach((level, dot) => {
    const style = (mark.el.children[dot] as HTMLElement).style
    style.opacity = Math.max(level, mark.look === "done" ? DONE_FLOOR : 0).toFixed(3)
  })
  return moving
}

function tick(): void {
  const step = Math.floor(performance.now() / STEP_MS)
  for (const mark of marks) if (!paint(mark, step)) marks.delete(mark)
  schedule()
}

function schedule(): void {
  timer = marks.size ? window.setTimeout(tick, STEP_MS - (performance.now() % STEP_MS) + 2) : undefined
}

function track(el: HTMLElement, look: DotLook, since: number): () => void {
  const step = Math.floor(performance.now() / STEP_MS)
  const age = since > 0 ? Math.max(Date.now() - since, 0) : Number.POSITIVE_INFINITY
  const mark: Mark = { el, look, step, held: Math.floor(age / STEP_MS) }
  if (paint(mark, step)) {
    marks.add(mark)
    if (timer === undefined) schedule()
  }
  return () => {
    marks.delete(mark)
  }
}

export type { DotLook }

export function StatusDots({
  look,
  since = 0,
  label,
  className,
}: { look: DotLook; since?: number; label?: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [began] = useState(since)
  useLayoutEffect(() => {
    const el = ref.current
    return el ? track(el, look, began) : undefined
  }, [look, began])
  return (
    <span
      ref={ref}
      className={cn(
        "inline-grid flex-none grid-cols-[repeat(3,3px)] auto-rows-[3px] gap-px self-center narrow:auto-rows-[4px] narrow:grid-cols-[repeat(3,4px)] narrow:gap-0.5",
        TONE[look],
        className,
      )}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : "true"}
      data-dots={look}
    >
      {NINE.map((dot) => (
        <i key={dot} className="rounded-full bg-current opacity-12" />
      ))}
    </span>
  )
}
