import { useLayoutEffect, useRef, useState } from "react"
import type { RowStatus } from "rove-bridge/protocol"
import { STEP_MS, dotLevels, dotsMove } from "../dot-levels.ts"
import { type DotLook, LOOK_TONE, type Tone, statusMark } from "../rail-glyphs.ts"
import { TONE } from "./tone.ts"

const GENTLE = 3
const DONE_FLOOR = 0.4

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

export function StatusDots({ status }: { status: RowStatus | undefined }) {
  const { look, tone } = statusMark(status)
  return <Dots key={look} look={look} tone={tone} since={status?.since ?? 0} />
}

export function LookDots({ look, animate = false }: { look: DotLook; animate?: boolean }) {
  return <Dots key={look} look={look} tone={LOOK_TONE[look]} since={animate ? Date.now() : 0} />
}

const DOT_TONE = (tone: Tone): string =>
  tone === "muted" ? "text-muted-foreground" : tone === "ink" ? "text-foreground" : TONE[tone]

export function BusyDots() {
  return <Dots look="working" tone="info" since={Date.now()} />
}

function Dots({ look, tone, since }: { look: DotLook; tone: Tone; since: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [began] = useState(since)
  useLayoutEffect(() => {
    const el = ref.current
    return el ? track(el, look, began) : undefined
  }, [look, began])
  return (
    <span
      ref={ref}
      className={`inline-grid flex-none grid-cols-[repeat(3,3px)] auto-rows-[3px] gap-px self-center narrow:auto-rows-[4px] narrow:grid-cols-[repeat(3,4px)] narrow:gap-0.5 ${DOT_TONE(tone)}`}
      aria-hidden="true"
      data-dots={look}
    >
      {Array.from({ length: 9 }, (_, dot) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a dot's place is its identity
        <i key={dot} className="rounded-full bg-current opacity-12" />
      ))}
    </span>
  )
}
