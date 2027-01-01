import { type TurnPhase, type TurnPlan, planOf } from "@sma1lboy/rove-core/engine/headless/turn-progress.ts"
import type { ScreenChat } from "@sma1lboy/rove-core/types/screen-chat.ts"
import { t } from "../../i18n/index.ts"
import type { Entry, ToolLine, Transcript } from "../transcript-data.ts"

const SHOWN_STEPS = 3
export const QUIET_MS = 60_000

export interface RunningTurn {
  readonly since?: number
  readonly tools: readonly ToolLine[]
  readonly tails: ReadonlyMap<number, number>
}

export function runningTurn(entries: readonly Entry[]): RunningTurn {
  const tails = new Map<number, number>()
  const tools: ToolLine[] = []
  let left = SHOWN_STEPS
  let at = entries.length - 1
  for (; at >= 0; at--) {
    const entry = entries[at] as Entry
    if (entry.role !== "assistant" && !entry.compaction) break
    if (left > 0 && entry.tools.length > 0) tails.set(entry.index, left)
    left -= entry.tools.length
    tools.unshift(...entry.tools)
  }
  const since = Date.parse(entries[at]?.at ?? "")
  return { ...(Number.isNaN(since) ? {} : { since }), tools, tails }
}

export function answeredTurns(entries: readonly Entry[], live: boolean, waits = false): ReadonlySet<number> {
  const answered = new Set<number>()
  let well: boolean | undefined = live ? waits : undefined
  for (const entry of [...entries].reverse()) {
    if (entry.role === "user") {
      well = entry.interrupted ? false : undefined
      continue
    }
    const aside = entry.notice || entry.compaction || entry.fileNews
    if (well === undefined && !aside)
      well = entry.role === "assistant" && entry.text.trim() !== "" && entry.tools.length === 0 && !entry.interrupted
    if (well) answered.add(entry.index)
  }
  return answered
}

export function foldedSteps(count: number, tail: number): number {
  if (count < 2) return 0
  if (tail === 0) return count
  return count - tail > 1 ? count - tail : 0
}

export const toolEnded =
  (transcript: Transcript) =>
  ({ callId: id }: ToolLine): boolean =>
    transcript.outputs.has(id) || transcript.ended.has(id) || transcript.failed.has(id)

const PARALLEL = 6
export function runningTool(turn: RunningTurn, transcript: Transcript | null): ToolLine | undefined {
  if (!transcript) return undefined
  const done = toolEnded(transcript)
  return turn.tools
    .slice(-PARALLEL)
    .filter((tool) => !done(tool))
    .at(-1)
}

export function listedPlan(transcript: Transcript | null, turn: RunningTurn): TurnPlan | undefined {
  let statuses = new Map<string, unknown>()
  let touched = false
  let whole = true
  const mine = new Set(turn.tools.map((tool) => tool.callId))
  for (const tool of transcript?.entries.flatMap((entry) => entry.tools) ?? []) {
    const name = tool.name.toLowerCase()
    const input = tool.input as { todos?: unknown; plan?: unknown; taskId?: unknown; status?: unknown } | null
    const list = name === "todowrite" ? input?.todos : name === "update_plan" ? input?.plan : undefined
    if (Array.isArray(list)) {
      statuses = new Map(list.map((step, i) => [String(i), step?.status]))
      whole = true
    } else if (name === "taskcreate") {
      const id = transcript?.outputs.get(tool.callId)?.match(/#(\w+)/)?.[1]
      if (!id) continue
      statuses.set(id, "pending")
    } else if (name === "taskupdate" && input?.taskId !== undefined) {
      const id = String(input.taskId)
      if (!statuses.has(id)) whole = false
      else if (input.status === "deleted") statuses.delete(id)
      else if (input.status !== undefined) statuses.set(id, input.status)
    } else continue
    touched ||= mine.has(tool.callId)
  }
  return touched && whole ? planOf([...statuses.values()]) : undefined
}

export interface TurnFacts {
  readonly compacting?: boolean
  readonly running?: string | undefined
  readonly last?: string | undefined
  readonly file?: boolean | undefined
  readonly writing?: boolean
}

export function turnText(facts: TurnFacts, phase: TurnPhase | undefined): string {
  if (facts.compacting) return t("transcript.compacting")
  if (facts.running) return facts.running
  const now =
    facts.writing || phase === "writing"
      ? t("turn.writing")
      : t(phase === "thinking" ? "turn.thinking" : "turn.preparing")
  return facts.last ? t("turn.after", { now, last: facts.last }) : now
}

export function waitedText(ms: number): string {
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 60) return minutes < 1 ? "" : t("turn.waitedMinutes", { n: minutes })
  return t("turn.waitedHours", { h: Math.floor(minutes / 60), m: minutes % 60 })
}

export const planText = (plan: TurnPlan): string => t("turn.plan", { done: plan.done, total: plan.total })

export const screenSign = (screen: ScreenChat, steps: number): string =>
  [steps, screen.status?.text.match(/[\d.]+k? tokens/)?.[0], JSON.stringify(screen.blocks.slice(-2))].join("|")
