import { appendFileSync, mkdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import type { EngineStartFailure } from "@sma1lboy/rove-core/types/start-failure.ts"
import { headlessLiveDir } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import type { BotReact } from "../../cards/react.ts"
import { markdownAsPlain } from "../../lib/pure/display/markdown-plain.ts"
import { withoutMemoryCitations } from "../adapters/codex-local/citation.ts"
import type { TurnPhase, TurnPlan, TurnProgress } from "./turn-progress.ts"

declare global {
  const ROVE_HEADLESS_TARGET: string | undefined
}

export const HEADLESS_SUBCOMMAND = "_headless"

export const HEADLESS_MODES = ["default", "acceptEdits", "plan", "auto", "bypassPermissions"] as const
export type HeadlessMode = (typeof HEADLESS_MODES)[number]

export interface HeadlessAsk {
  readonly id: string
  readonly title: string
  readonly body: readonly string[]
  readonly options: readonly { readonly key: string; readonly label: string; readonly detail?: string }[]
  readonly steps?: readonly { readonly label: string; readonly current?: true; readonly done?: true }[]
  readonly question?: true
}

export interface HeadlessModel {
  readonly id: string
  readonly label?: string
}

export interface HeadlessModeError {
  readonly mode: HeadlessMode
  readonly message: string
  readonly at: number
}

export interface HeadlessFollowUp {
  readonly id: string
  readonly text: string
  readonly sending?: true
  readonly step?: true
  readonly taken?: true
  readonly at?: number
}

export interface HeadlessSentFollowUp {
  readonly id: string
  readonly text: string
  readonly at: number
}

export interface HeadlessFollowUpAck {
  readonly token: string
  readonly ok: boolean
  readonly reason?: string
}

export interface HeadlessTaken {
  readonly id: string
  readonly refused?: true
}

export interface LiveReact extends BotReact {
  readonly at?: number
}

export interface HeadlessLive {
  readonly pid: number
  readonly build?: string
  readonly canRenew?: true
  readonly draft?: boolean
  readonly movedAt?: number
  readonly engine: string
  readonly starting?: true
  readonly working: boolean
  readonly progress?: TurnProgress | null
  readonly checkin?: boolean
  readonly nudge?: boolean
  readonly stopped?: boolean
  readonly sessionId?: string
  readonly followUps?: boolean
  readonly followUpsKept?: boolean
  readonly takesMidTurn?: "now" | "step"
  readonly followUpsWaiting?: readonly HeadlessFollowUp[]
  readonly followUpsSent?: readonly HeadlessSentFollowUp[]
  readonly followUpAcks?: readonly HeadlessFollowUpAck[]
  readonly defersCards?: boolean
  readonly took?: readonly HeadlessTaken[]
  readonly compacting?: boolean
  readonly background?: boolean
  readonly mode: HeadlessMode | null
  readonly modes: readonly HeadlessMode[]
  readonly lockedModes?: readonly HeadlessMode[]
  readonly modeError?: HeadlessModeError | null
  readonly text: string
  readonly settled: string
  readonly settledAt?: number
  readonly reacts?: readonly LiveReact[]
  readonly tool: string | null
  readonly toolId?: string
  readonly output?: string
  readonly typing?: boolean
  readonly ask: HeadlessAsk | null
  readonly model?: string | null
  readonly models?: readonly HeadlessModel[]
  readonly modelError?: string | null
  readonly compactWindow?: number | null
  readonly error?: string | null
  readonly failure?: EngineStartFailure | null
}

export type HeadlessControl =
  | { readonly op: "renew"; readonly pid: number; readonly until: number; readonly movedAt?: number }
  | { readonly op: "follow-up"; readonly id: string; readonly text: string; readonly when?: "turnEnd" | "now" }
  | { readonly op: "send-now"; readonly id: string; readonly token?: string }
  | { readonly op: "cancel-follow-up"; readonly id: string; readonly token: string }
  | { readonly op: "answer"; readonly id: string; readonly key: string }
  | { readonly op: "reply"; readonly text: string; readonly own?: true; readonly ask?: string }
  | {
      readonly op: "message"
      readonly id: string
      readonly text: string
      readonly own?: true
      readonly peer?: true
      readonly ask?: string
    }
  | { readonly op: "mode"; readonly mode: HeadlessMode }
  | { readonly op: "model"; readonly model: string }
  | { readonly op: "effort"; readonly effort: string }
  | { readonly op: "compactWindow"; readonly window: number | null }
  | { readonly op: "moved"; readonly at: number; readonly error?: string }

const SAFE = /^[A-Za-z0-9_-]{1,64}$/

export function headlessBase(taskId: string, tabId: string, homeDir?: string): string {
  if (!SAFE.test(taskId) || !SAFE.test(tabId)) throw new Error("bad task or tab id")
  return join(headlessLiveDir(homeDir), `${taskId}.${tabId}`)
}

export const headlessLivePath = (taskId: string, tabId: string, homeDir?: string): string =>
  `${headlessBase(taskId, tabId, homeDir)}.json`

export const headlessControlPath = (taskId: string, tabId: string, homeDir?: string): string =>
  `${headlessBase(taskId, tabId, homeDir)}.control`

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

export function readHeadlessLive(path: string): HeadlessLive | null {
  try {
    const live = JSON.parse(readFileSync(path, "utf8")) as HeadlessLive
    if (typeof live.pid !== "number" || !alive(live.pid) || live.starting) return null
    if (live.engine !== "codex") return live
    return {
      ...live,
      text: withoutMemoryCitations(live.text ?? "", true),
      settled: withoutMemoryCitations(live.settled ?? ""),
    }
  } catch {
    return null
  }
}

export const headlessRunning = (taskId: string, tabId: string): boolean =>
  SAFE.test(taskId) && SAFE.test(tabId) && readHeadlessLive(headlessLivePath(taskId, tabId)) !== null

export function headlessPid(path: string): number | null {
  try {
    const { pid } = JSON.parse(readFileSync(path, "utf8")) as HeadlessLive
    return typeof pid === "number" && alive(pid) ? pid : null
  } catch {
    return null
  }
}

export function lastHeadless(path: string): Pick<HeadlessLive, "pid" | "error"> | null {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as HeadlessLive
  } catch {
    return null
  }
}

export const defersOpenCard = (live: HeadlessLive | null): boolean => live?.ask != null && live.defersCards === true

export function canRenewHost(live: Omit<HeadlessLive, "pid">): boolean {
  return !(
    live.starting ||
    live.working ||
    live.checkin ||
    live.typing ||
    live.draft ||
    live.ask ||
    live.compacting ||
    live.background ||
    live.followUpsWaiting?.length
  )
}

export function sendHeadlessControl(path: string, control: HeadlessControl): void {
  mkdirSync(dirname(path), { recursive: true })
  appendFileSync(path, `${JSON.stringify(control)}\n`)
}

export interface HeadlessHost {
  readonly cwd: string
  say(text: string): void
  note(text: string): void
  stream(delta: string): void
  settle(text: string): void
  tool(label: string | null, id?: string): void
  output(text: string): void
  moved(phase?: TurnPhase): void
  plan(plan: TurnPlan | undefined): void
  compacting(active: boolean): void
  compacted(): void
  update(patch: {
    readonly mode?: HeadlessMode
    readonly model?: string
    readonly models?: readonly HeadlessModel[]
    readonly modelError?: string | null
    readonly typing?: boolean
    readonly background?: boolean
  }): void
  turnStart(): void
  turnEnd(error?: string): void
  ask(card: HeadlessAsk, signal?: AbortSignal): Promise<string>
  keep(card: HeadlessAsk): void
  session(id: string): void
  read(id: string): void
  unread(id: string): void
}

export interface HeadlessSession {
  readonly mode: HeadlessMode | null
  readonly lockedModes?: readonly HeadlessMode[]
  readonly model: string | null
  readonly compactWindow?: number | null
  readonly prompt?: string
  readonly done: Promise<void>
  send(text: string): void
  steer?(text: string, id: string): Promise<boolean>
  readonly steersInto?: "now" | "step"
  unsteer?(id: string): Promise<boolean>
  interrupt(): Promise<unknown>
  setMode(mode: HeadlessMode): Promise<unknown>
  setModel(model: string): Promise<unknown>
  setEffort?(effort: string): void
  setCompactWindow?(window: number | null): Promise<unknown>
  ready?(): void
  close(): void
}

export const ASK_REPLIED = "replied"
export const ASK_SAID = "said"
export const ASK_STEP = "step:"

export const replyKey = (card: Pick<HeadlessAsk, "question">, own: boolean): string =>
  own && card.question ? ASK_SAID : ASK_REPLIED

export async function askSteps(
  host: Pick<HeadlessHost, "ask" | "keep">,
  id: string,
  cards: readonly (Pick<HeadlessAsk, "title" | "options"> & { readonly label?: string })[],
  last: (key: string) => boolean,
): Promise<(string | undefined)[]> {
  const keys: (string | undefined)[] = cards.map(() => undefined)
  const cardAt = (at: number): HeadlessAsk => {
    const card = cards[at] as (typeof cards)[number]
    return {
      id: `${id}:${at}`,
      title: card.title,
      body: [],
      options: card.options,
      question: true,
      ...(cards.length > 1 && {
        steps: cards.map((step, i) => ({
          label: step.label?.trim() || String(i + 1),
          ...(i === at && { current: true as const }),
          ...(keys[i] !== undefined && { done: true as const }),
        })),
      }),
    }
  }
  for (let at = 0; at !== -1; ) {
    const key = await host.ask(cardAt(at))
    if (key.startsWith(ASK_STEP)) {
      const to = Number(key.slice(ASK_STEP.length))
      if (cards[to]) at = to
      continue
    }
    if (key === ASK_REPLIED && cards.length > 1)
      cards.forEach((_, i) => {
        if (keys[i] === undefined) host.keep(cardAt(i))
      })
    keys[at] = key
    if (last(key)) break
    at = keys.indexOf(undefined)
  }
  return keys
}

export const ASK_DEFERRED =
  "The user has not answered yet and sent a message instead; it follows, handle it first. Rove keeps this question open for them, and their answer reaches you later as a message that starts with [ROVE GATE … answered]. Do not ask it again."

export const ASK_IN_WORDS =
  "The user replied in their own words instead of picking an option; their message follows. If it answers this question, take it as the answer and carry on. If it does not, handle it first, then ask again only what you still need to know. Rove has closed this question card."

export const ASK_DISMISSED = "The user dismissed the question."

export const APPROVAL_DEFERRED =
  "This did not run: the user has not decided yet and sent a message instead; it follows, handle it first. Rove keeps the request open for them. If they allow it later, a message that starts with [ROVE GATE … answered] says so; run it again then, not before."

const ROVE_LINK = /\[[^\]\n]+\]\(rove:\/\/[^)\s]+\)/g

export const plainTitle = (card: Pick<HeadlessAsk, "title" | "question">): string =>
  card.question ? markdownAsPlain(card.title, 500) : card.title

export function deferredGate(card: HeadlessAsk): {
  readonly question: string
  readonly options: readonly { readonly key: string; readonly label: string; readonly detail?: string }[]
  readonly context?: string
  readonly group?: string
  readonly header?: string
  readonly approval?: true
} {
  const [first = "", ...rest] = card.body
  const question = [plainTitle(card).trim(), first.trim()].filter(Boolean).join("\n").slice(0, 500) || "?"
  const options = card.options
    .filter((option) => option.key !== "always" && option.label.trim())
    .slice(0, 6)
    .map((option, n) => ({
      key: String(n + 1),
      label: option.label,
      ...(option.detail ? { detail: option.detail } : {}),
    }))
  const links = card.question ? (card.title.match(ROVE_LINK) ?? []) : []
  const context = [...rest, ...links].join("\n").slice(0, 4000)
  const group = /^(.+):\d+$/.exec(card.id)?.[1]
  const header = card.steps?.find((step) => step.current)?.label
  return {
    question,
    options,
    ...(context ? { context } : {}),
    ...(group ? { group } : {}),
    ...(header ? { header } : {}),
    ...(card.question ? {} : { approval: true }),
  }
}

export const LOCKED_MODE_MESSAGE = "this session was not started with permissions skipped"

export type HeadlessRunner = (argv: readonly string[], host: HeadlessHost) => Promise<HeadlessSession>

export interface HeadlessEngine {
  readonly modes: readonly HeadlessMode[]
  readonly effort?: "live" | "restart"
  readonly load: () => Promise<HeadlessRunner>
}

const OUTPUT_TAIL = 4000

export const outputTail = (text: string): string => text.slice(-OUTPUT_TAIL)

export function toolLabel(name: string, input: Record<string, unknown>): string {
  const arg = input.command ?? input.file_path ?? input.pattern ?? input.url ?? input.description ?? input.prompt
  const text = typeof arg === "string" ? arg.replace(/\s+/g, " ").slice(0, 160) : ""
  return text ? `${name} ${text}` : name
}
