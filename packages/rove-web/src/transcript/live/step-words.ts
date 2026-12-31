import type { ScreenBlock } from "@sma1lboy/rove-core/types/screen-chat.ts"
import { useEffect, useRef, useState } from "react"
import { locale } from "../../i18n/index.ts"
import { type NoteDetail, countingText, replyText } from "../screen-chat.ts"
import type { ToolLine } from "../transcript-data.ts"
import { type StepBrief, type TitleOf, counted, countedBrief, sameStep, screenBrief } from "./step-brief.ts"

export const NAME_WAIT_MS = 700

type Step = Extract<ScreenBlock, { kind: "tool" }>

interface Said {
  readonly since: number
  readonly text: string
  readonly brief?: StepBrief
  readonly bare?: boolean
}
type SaidSteps = ReadonlyMap<string, Said>
export type StepWords = ReadonlyMap<number, StepBrief | null>

interface Steps {
  readonly blocks: readonly ScreenBlock[]
  readonly saved?: ToolLine | undefined
  readonly steps?: ReadonlyMap<number, NoteDetail> | undefined
  readonly titleOf: TitleOf
}

const sameAtEnd = (block: Step, brief: StepBrief, titleOf: TitleOf): boolean =>
  block.state === "running"
    ? brief.name !== "Rove"
    : screenBrief({ ...block, state: "running" }, titleOf).line === brief.line && brief.name !== "Rove"

export function stepWords(
  was: SaidSteps,
  now: number,
  { blocks, saved, steps, titleOf }: Steps,
): { said: SaidSteps; words: StepWords; wait: number } {
  const said = new Map<string, Said>()
  const words = new Map<number, StepBrief | null>()
  const named = saved && blocks.slice(0, -1).some((block) => block.kind === "tool" && sameStep(block, saved, titleOf))
  const lines = [...was.values()].filter((each) => each.text !== "")
  const moved = blocks.filter((block) => countingText(block) !== undefined).length <= lines.length
  let wait = Number.POSITIVE_INFINITY
  let after = ""
  for (const [i, block] of blocks.entries()) {
    const text = countingText(block)
    const count = text === undefined ? null : counted(text)
    if (block.kind === "text") after = replyText([block])
    if (block.kind !== "tool" && !count) continue
    const whose = count ? `after ${after}` : block.kind === "tool" ? `${block.name} ${block.arg}` : ""
    let nth = 0
    while (said.has(`${locale.get()} ${nth} ${whose}`)) nth++
    const key = `${locale.get()} ${nth} ${whose}`
    const tools = steps?.get(i)?.tools ?? []
    const known = i === blocks.length - 1 && !(count && named) ? saved : undefined
    const brief = count
      ? countedBrief(count, tools.length > 0 ? tools : known ? [known] : [], titleOf)
      : screenBrief(block as Step, titleOf, known)
    const bare = count?.acts.some((act) => act.what !== "" && act.what === brief.summary) === true
    const old = was.get(key) ?? (count && moved ? lines.find((each) => each.brief && each.text === text) : undefined)
    const since = old?.since ?? now
    if (bare && !old?.brief && now - since < NAME_WAIT_MS) {
      wait = Math.min(wait, NAME_WAIT_MS - (now - since))
      said.set(key, { since, text: text ?? "" })
      words.set(i, null)
      continue
    }
    const adds = old?.bare && brief.name === old.brief?.name
    const holds = block.kind === "tool" && block.name ? sameAtEnd(block, brief, titleOf) : bare || count?.running
    const kept = !adds && holds ? old?.brief : undefined
    const keeps = kept && brief.said ? { ...kept, said: brief.said } : kept
    said.set(key, { since, text: text ?? "", brief: keeps ?? brief, bare: keeps ? old?.bare === true : bare })
    words.set(i, keeps ?? brief)
  }
  return { said, words, wait }
}

export function useStepWords(chat: string, steps: Steps): StepWords {
  const kept = useRef<{ chat: string; said: SaidSteps }>({ chat, said: new Map() })
  const [, redraw] = useState(0)
  if (kept.current.chat !== chat) kept.current = { chat, said: new Map() }
  const { said, words, wait } = stepWords(kept.current.said, performance.now(), steps)
  kept.current.said = said
  useEffect(() => {
    if (!Number.isFinite(wait)) return
    const timer = setTimeout(() => redraw((n) => n + 1), wait)
    return () => clearTimeout(timer)
  })
  return words
}
