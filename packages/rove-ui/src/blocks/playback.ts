import { useCallback, useEffect, useRef, useState } from "react"

export type Step =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "reasoning"; readonly text: string }
  | {
      readonly kind: "tool"
      readonly name: string
      readonly summary: string
      readonly ms: number
      readonly input?: unknown
      readonly output?: unknown
      readonly error?: string
    }
  | { readonly kind: "approval"; readonly title: string; readonly tool: string; readonly detail: string }
  | { readonly kind: "plan"; readonly title: string; readonly items: readonly string[] }
  | {
      readonly kind: "diff"
      readonly filename: string
      readonly language: string
      readonly before: string
      readonly after: string
    }
  | { readonly kind: "terminal"; readonly command: string; readonly output: string; readonly exitCode: number }

export type LiveStep = Step & {
  readonly id: number
  readonly state: "running" | "done"
  readonly shown: number
  readonly since: number
  readonly took: number
  readonly answer?: "allowed" | "denied"
}

const TEXT_TICK = 24
const TEXT_CHARS = 4
const THINK_CHARS = 6
const HOLD = 420

const lengthOf = (step: Step): number =>
  step.kind === "text" || step.kind === "reasoning"
    ? step.text.length
    : step.kind === "terminal"
      ? step.output.length
      : 0

export function usePlayback(
  steps: readonly Step[],
  playing: boolean,
  start: "begin" | "end" = "begin",
): {
  live: readonly LiveStep[]
  done: boolean
  answer: (id: number, answer: "allowed" | "denied") => void
} {
  const [at, setAt] = useState(start === "end" ? steps.length : 0)
  const [shown, setShown] = useState(0)
  const [since, setSince] = useState(() => Date.now())
  const [answers, setAnswers] = useState<Readonly<Record<number, "allowed" | "denied">>>({})
  const took = useRef<Record<number, number>>({})
  const step = steps[at]
  const still = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches
  const next = useCallback(() => {
    took.current[at] = Date.now() - since
    setAt(at + 1)
    setShown(0)
    setSince(Date.now())
  }, [at, since])
  useEffect(() => {
    if (!playing || !step) return
    const total = lengthOf(step)
    if (step.kind === "approval") {
      if (!answers[at]) return
      const id = window.setTimeout(next, HOLD)
      return () => window.clearTimeout(id)
    }
    if (total > 0 && shown < total) {
      const by = still ? total : step.kind === "text" ? TEXT_CHARS : step.kind === "reasoning" ? THINK_CHARS : 48
      const id = window.setTimeout(() => setShown(Math.min(total, shown + by)), TEXT_TICK)
      return () => window.clearTimeout(id)
    }
    const wait =
      step.kind === "tool" ? (still ? 0 : step.ms) : step.kind === "plan" || step.kind === "diff" ? HOLD : 160
    const id = window.setTimeout(next, wait)
    return () => window.clearTimeout(id)
  }, [playing, step, shown, at, answers, next, still])
  const live = steps.slice(0, at + 1).map(
    (s, id): LiveStep => ({
      ...s,
      id,
      state: id < at || !playing ? "done" : "running",
      shown: id < at ? lengthOf(s) : shown,
      since: id < at ? 0 : since,
      took: took.current[id] ?? (s.kind === "tool" ? s.ms : s.kind === "reasoning" ? s.text.length * 18 : 0),
      answer: answers[id] ?? (id < at && s.kind === "approval" ? "allowed" : undefined),
    }),
  )
  return {
    live,
    done: at >= steps.length,
    answer: (id, answer) => setAnswers((was) => ({ ...was, [id]: answer })),
  }
}
