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

export type ToastOptions = Pick<NotifyInput, "key" | "hint" | "action">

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
