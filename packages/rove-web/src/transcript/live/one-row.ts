import type { ScreenBlock } from "@sma1lboy/rove-core/types/screen-chat.ts"
import { useMemo, useRef } from "react"
import type { liveTail } from "../screen-chat.ts"
import type { Entry, ToolLine, Transcript } from "../transcript-data.ts"
import { type TitleOf, sameStep } from "./step-brief.ts"
import { runningTurn, toolEnded } from "./turn.ts"

type Step = Extract<ScreenBlock, { kind: "tool" }>

export interface StepSeen {
  readonly step: Step
  readonly nth: number
  readonly before: ReadonlySet<string>
  readonly drawn: boolean
  readonly saved?: string | undefined
}

const equal = (block: ScreenBlock, step: Step): boolean =>
  block.kind === "tool" && block.name === step.name && block.arg === step.arg

export function seeStep(
  was: StepSeen | null,
  screen: readonly ScreenBlock[],
  drawn: readonly ScreenBlock[],
  tools: readonly ToolLine[],
  ended: (tool: ToolLine) => boolean,
  titleOf: TitleOf,
): StepSeen | null {
  const step = screen.at(-1)
  if (step?.kind !== "tool") return null
  const nth = screen.filter((block) => equal(block, step)).length
  const same = was?.nth === nth && equal(step, was.step) ? was : null
  if (!same && step.state !== "running") return null
  const before = same?.before ?? new Set(tools.filter(ended).map((tool) => tool.callId))
  const saved =
    same?.saved ?? tools.filter((tool) => !before.has(tool.callId) && sameStep(step, tool, titleOf)).at(-1)?.callId
  return { step, nth, before, drawn: same?.drawn === true || drawn.includes(step), saved }
}

type Tail = ReturnType<typeof liveTail>

export function oneRow(seen: StepSeen | null, tail: Tail): { tail: Tail; hidden?: string | undefined } {
  if (!seen?.drawn) return { tail }
  const { step, saved } = seen
  if (step.state === "running") return { tail, hidden: saved }
  if (saved) return { tail: { ...tail, blocks: tail.blocks.filter((block) => block !== step) } }
  return { tail: tail.blocks.length > 0 ? tail : { ...tail, blocks: [step] } }
}

const NONE: { chat: string; seen: StepSeen | null } = { chat: "", seen: null }

export function useOneRow(o: {
  chat: string
  tail: Tail | null
  screen: readonly ScreenBlock[] | undefined
  entries: readonly Entry[]
  transcript: Transcript | null
  titleOf: TitleOf
}): { tail: Tail | null; hidden?: string | undefined } {
  const { chat, tail, screen, entries, transcript, titleOf } = o
  const kept = useRef(NONE)
  return useMemo(() => {
    const was = kept.current.chat === chat ? kept.current.seen : null
    const seen =
      tail?.from === null && screen && transcript
        ? seeStep(was, screen, tail.blocks, runningTurn(entries).tools, toolEnded(transcript), titleOf)
        : null
    kept.current = { chat, seen }
    return tail ? oneRow(seen, tail) : { tail }
  }, [chat, tail, screen, entries, transcript, titleOf])
}

export function withoutStep(entries: readonly Entry[], callId: string): Entry[] {
  return entries.flatMap((entry) => {
    const tools = entry.tools.filter((tool) => tool.callId !== callId)
    if (tools.length === entry.tools.length) return [entry]
    return entry.text === "" && tools.length === 0 ? [] : [{ ...entry, tools }]
  })
}
