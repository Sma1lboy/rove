export type NotificationKind = "done" | "needs_input" | "error"

export interface ToastAction {
  readonly label: string
  readonly onPress: () => void
}

export interface Toast {
  readonly id: number
  readonly kind: NotificationKind
  readonly taskId: string
  readonly tabId: string
  readonly title: string
  readonly body?: string
  readonly key?: string
  readonly hint?: string
  readonly action?: ToastAction
}

export interface NotifyInput {
  readonly kind: NotificationKind
  readonly taskId: string
  readonly tabId: string
  readonly title: string
  readonly body?: string
  readonly silent?: boolean
  readonly turnEnd?: boolean
  readonly key?: string
  readonly hint?: string
  readonly action?: ToastAction
}

export type ToastOptions = Pick<NotifyInput, "body" | "key" | "hint" | "action" | "silent">

export const TOAST_DURATION_MS = 4500

export const FINISHED_ALERTS_KEY = "notifications.finished.enabled"

export const MUTED_TASKS_KEY = "notifications.mutedTasks"

export function mutedTaskIds(stored: unknown): ReadonlySet<string> {
  if (!Array.isArray(stored)) return new Set()
  return new Set(stored.filter((id): id is string => typeof id === "string"))
}

export function toggleMutedTask(stored: unknown, taskId: string): string[] {
  const ids = new Set(mutedTaskIds(stored))
  if (ids.has(taskId)) ids.delete(taskId)
  else ids.add(taskId)
  return [...ids]
}

export function unreadKey(taskId: string, tabId: string): string {
  return `${taskId}:${tabId}`
}

export function addUnread(
  prev: ReadonlyMap<string, NotificationKind>,
  input: NotifyInput,
): ReadonlyMap<string, NotificationKind> {
  const key = unreadKey(input.taskId, input.tabId)
  const existing = prev.get(key)
  if (existing === "needs_input" || existing === "error") return prev
  const next = new Map(prev)
  next.set(key, input.kind)
  return next
}

export function removeUnread(
  prev: ReadonlyMap<string, NotificationKind>,
  taskId: string,
  tabId: string,
): ReadonlyMap<string, NotificationKind> {
  const key = unreadKey(taskId, tabId)
  if (!prev.has(key)) return prev
  const next = new Map(prev)
  next.delete(key)
  return next
}

export function shouldShowToast(kind: NotificationKind, toastEnabled: boolean): boolean {
  return kind === "error" || toastEnabled
}

export function shouldAlert(
  input: Pick<NotifyInput, "kind" | "turnEnd">,
  finishedEnabled: boolean,
  muted = false,
): boolean {
  if (muted) return input.kind === "error"
  return finishedEnabled || input.kind !== "done" || input.turnEnd !== true
}

export function shouldPlaySound(input: Pick<NotifyInput, "silent">, soundEnabled: boolean, muted = false): boolean {
  return soundEnabled && input.silent !== true && !muted
}

export function attentionKindFor(state: string): NotificationKind | null {
  if (state === "permission_needed") return "needs_input"
  if (state === "error" || state === "rate_limited" || state === "dead") return "error"
  if (state === "turn_complete") return "done"
  return null
}

export function chipAttentionKind(turn: string): NotificationKind | null {
  if (turn === "done") return "done"
  if (turn === "error" || turn === "rate_limited" || turn === "dead") return "error"
  if (turn === "needs_input") return "needs_input"
  return null
}

export function attentionEdges(
  prev: ReadonlyMap<string, string> | null,
  next: ReadonlyMap<string, string>,
  skip: string | null,
  kindFor: (state: string) => NotificationKind | null,
): readonly { key: string; kind: NotificationKind }[] {
  if (prev === null) return []
  const out: { key: string; kind: NotificationKind }[] = []
  for (const [key, state] of next) {
    if (key === skip) continue
    if (prev.get(key) === state) continue
    const kind = kindFor(state)
    if (kind) out.push({ key, kind })
  }
  return out
}

const ASKING_STATES: ReadonlySet<string> = new Set(["decision_needed", "report_missing"])
const MID_TURN: ReadonlySet<string | undefined> = new Set(["running", "permission_needed"])

export const DONE_HOLD_MS = 1500

export interface EpisodeCut {
  readonly autoAt?: number
  readonly resumingAt?: number
  readonly needs?: string
  readonly error?: string
}

export interface AskingEpisode {
  readonly taskId: string | null
  readonly tabId?: string | null
  readonly state: string
  readonly at: number
  readonly later?: boolean
  readonly episodeKey?: string
  readonly gateId?: string
  readonly owed?: boolean
  readonly interrupted?: EpisodeCut
}

const triedAndLeft = (cut: EpisodeCut | undefined): boolean =>
  cut !== undefined && (cut.needs !== undefined || !!cut.error)

const continuesAlone = (cut: EpisodeCut | undefined): boolean =>
  cut !== undefined && !triedAndLeft(cut) && (cut.autoAt !== undefined || cut.resumingAt !== undefined)

export interface TaskAlert {
  readonly taskId: string
  readonly kind: NotificationKind
  readonly ask?: AskingEpisode
}

export interface FarSession {
  readonly machine: string
  readonly away: boolean
}

export function farSessions(
  rows: readonly { readonly id: string; readonly machine?: { readonly id: string; readonly stale?: boolean } }[],
): ReadonlyMap<string, FarSession> {
  return new Map(
    rows.flatMap(({ id, machine }) => (machine ? [[id, { machine: machine.id, away: machine.stale === true }]] : [])),
  )
}

export function askingEpisodes<T extends AskingEpisode>(items: readonly T[]): T[] {
  return items.filter((item) => item.taskId !== null && !item.later && !item.owed && ASKING_STATES.has(item.state))
}

export function silentAlert(alert: Pick<TaskAlert, "ask">, dispatched: boolean): boolean {
  return dispatched && alert.ask?.state !== "decision_needed"
}

export class AlertWatch {
  private states: ReadonlyMap<string, string> | null = null
  private seen: ReadonlySet<string> = new Set()
  private met: ReadonlySet<string> = new Set()
  private readonly asking = new Set<string>()
  private readonly unsaid = new Set<string>()
  private readonly heard = new Map<string, number>()
  private readonly held = new Map<string, ReturnType<typeof setTimeout>>()

  constructor(private readonly holdMs = DONE_HOLD_MS) {}

  next(
    read: ReadonlyMap<string, string>,
    episodes: readonly AskingEpisode[],
    emit: (alert: TaskAlert) => void,
    far: ReadonlyMap<string, FarSession> = new Map(),
    since: (key: string) => number | undefined = () => undefined,
  ): void {
    const before = this.states
    const states = new Map([...read].map(([id, state]) => [id, far.get(id)?.away ? (before?.get(id) ?? "") : state]))
    const firstLook = (id: string) => {
      const there = far.get(id)
      return there !== undefined && !this.met.has(there.machine)
    }
    const asks = askingEpisodes(episodes).filter((ask) => ask.taskId !== null && states.has(ask.taskId))
    const keyOf = (ask: AskingEpisode) => `${ask.episodeKey ?? `${ask.taskId}:${ask.state}`}:${ask.at}`
    const open = new Set(asks.map((ask) => ask.taskId as string))
    for (const id of this.asking)
      if (!open.has(id) || (states.get(id) === "running" && !MID_TURN.has(before?.get(id)))) this.asking.delete(id)

    const asked = new Set<string>()
    for (const ask of before ? asks : []) {
      const taskId = ask.taskId as string
      if (this.seen.has(keyOf(ask)) || firstLook(taskId)) continue
      this.asking.add(taskId)
      clearTimeout(this.held.get(taskId))
      this.held.delete(taskId)
      if (asked.has(taskId)) continue
      asked.add(taskId)
      emit({ taskId, kind: "needs_input", ask })
    }
    const cuts = new Map(episodes.flatMap((item) => (item.taskId && item.interrupted ? [[item.taskId, item]] : [])))
    for (const taskId of this.unsaid) {
      const ask = cuts.get(taskId)
      if (continuesAlone(ask?.interrupted)) continue
      this.unsaid.delete(taskId)
      if (ask && triedAndLeft(ask.interrupted)) emit({ taskId, kind: "error", ask })
    }
    for (const { key: taskId, kind } of attentionEdges(before, states, null, attentionKindFor)) {
      if (firstLook(taskId)) continue
      if (states.get(taskId) === "dead" && continuesAlone(cuts.get(taskId)?.interrupted)) {
        this.unsaid.add(taskId)
        continue
      }
      const quiet = [undefined, "", "idle"].includes(before?.get(taskId))
      if (quiet && (since(taskId) ?? Number.POSITIVE_INFINITY) <= (this.heard.get(taskId) ?? -1)) continue
      if (kind === "done") this.hold(taskId, emit)
      else if (kind !== "needs_input" || !asked.has(taskId)) emit({ taskId, kind })
    }
    for (const [key, state] of states) {
      if (before && !attentionKindFor(state)) continue
      const filed = episodes.filter((item) => item.taskId === key).map((item) => item.at)
      this.heard.set(key, Math.max(this.heard.get(key) ?? -1, since(key) ?? -1, ...filed))
    }
    this.states = states
    this.met = new Set([...far.values()].filter((s) => !s.away || this.met.has(s.machine)).map((s) => s.machine))
    this.seen = new Set(asks.map(keyOf))
  }

  close(): void {
    for (const timer of this.held.values()) clearTimeout(timer)
    this.held.clear()
  }

  private hold(taskId: string, emit: (alert: TaskAlert) => void): void {
    if (this.asking.has(taskId)) return
    if (this.holdMs === 0) {
      emit({ taskId, kind: "done" })
      return
    }
    clearTimeout(this.held.get(taskId))
    this.held.set(
      taskId,
      setTimeout(() => {
        this.held.delete(taskId)
        emit({ taskId, kind: "done" })
      }, this.holdMs),
    )
  }
}

function sanitizeOscBody(body: string): string {
  let out = ""
  let segmentStart = 0
  for (let i = 0; i < body.length; i++) {
    const code = body.charCodeAt(i)
    if (code > 0x1f && (code < 0x7f || code > 0x9f)) continue
    out += `${body.slice(segmentStart, i)} `
    segmentStart = i + 1
  }
  return segmentStart === 0 ? body : out + body.slice(segmentStart)
}

export function osc9(body: string): string {
  return `\x1b]9;${sanitizeOscBody(body)}\x07`
}
