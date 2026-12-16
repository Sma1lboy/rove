import type { GateRow, RowStatus, TaskRow, TaskRowPr } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { createStore } from "../store.ts"
import type { Entry } from "../transcript/transcript-data.ts"

export type BotAction = "idle" | "working" | "waiting" | "done"

const AVATARS = [
  {
    idle: new URL("../bot-avatars/1.png", import.meta.url).href,
    workingStill: new URL("../bot-avatars/1-typing.webp", import.meta.url).href,
    working: new URL("../bot-avatars/1-working.webp", import.meta.url).href,
    waiting: new URL("../bot-avatars/1-waiting.webp", import.meta.url).href,
    done: new URL("../bot-avatars/1-done.webp", import.meta.url).href,
  },
  {
    idle: new URL("../bot-avatars/2.png", import.meta.url).href,
    workingStill: new URL("../bot-avatars/2-typing.webp", import.meta.url).href,
    working: new URL("../bot-avatars/2-working.webp", import.meta.url).href,
    waiting: new URL("../bot-avatars/2-waiting.webp", import.meta.url).href,
    done: new URL("../bot-avatars/2-done.webp", import.meta.url).href,
  },
] as const

export const HAIRS = [
  "short",
  "long",
  "bob",
  "twin",
  "spiky",
  "pony",
  "curly",
  "bun",
  "straight",
  "side",
  "space",
  "hawk",
  "pixie",
] as const
export const ACCS = [
  "glasses",
  "headphones",
  "cap",
  "bow",
  "cat",
  "crown",
  "scarf",
  "star",
  "sunglasses",
  "mask",
  "beret",
  "beanie",
  "bunny",
  "flower",
  "halo",
  "bowtie",
  "bear",
  "sprout",
  "pins",
  "party",
  "cherries",
  "drops",
] as const
export const HAIR_COLORS = [
  "#17474f",
  "#f58a4b",
  "#7a5ad6",
  "#f2c94c",
  "#5a3a30",
  "#3fa860",
  "#ec7aa5",
  "#2b2b30",
  "#e9e9ee",
]

export interface BotLook {
  readonly hair?: string
  readonly color?: string
  readonly acc?: readonly string[]
}

export function visibleLook(look: BotLook): BotLook {
  const hair = look.hair === "helmet" ? "helmet" : HAIRS.find((id) => id === look.hair)
  const acc = Array.isArray(look.acc) ? [...new Set(look.acc.filter((id) => ACCS.includes(id)))] : []
  const color =
    typeof look.color === "string" && /^#[0-9a-f]{6}$/i.test(look.color) ? look.color.toLowerCase() : undefined
  return { hair, color, acc }
}

export interface BotFace {
  readonly images: Partial<Record<BotAction, string>>
  readonly look?: BotLook
  readonly off?: readonly string[]
}

export const botPart = (name: string): string => new URL(`../bot-avatars/parts/${name}.webp`, import.meta.url).href

const warmed: HTMLImageElement[] = []

export function warmBotParts(): void {
  if (warmed.length > 0) return
  for (const name of ["base", "base-under", ...HAIRS.map((h) => `hair-${h}`), ...ACCS.map((x) => `acc-${x}`)]) {
    const img = new Image()
    img.src = botPart(name)
    void img.decode().catch(() => {})
    warmed.push(img)
  }
}

const LOOKS_KEY = "rove.botLooks"
const disk = typeof localStorage === "undefined" ? null : localStorage

export function keptLooks(raw: string | null): Readonly<Record<string, BotFace>> {
  try {
    const looks: unknown = JSON.parse(raw ?? "{}")
    if (!looks || typeof looks !== "object" || Array.isArray(looks)) return {}
    return Object.fromEntries(
      Object.entries(looks as Record<string, BotLook>)
        .filter(([, look]) => look && typeof look === "object")
        .map(([id, look]) => [id, { images: {}, look }]),
    )
  } catch {
    return {}
  }
}

export const botFaces = createStore<Readonly<Record<string, BotFace>>>(keptLooks(disk?.getItem(LOOKS_KEY) ?? null))

botFaces.subscribe(() => {
  const looks = Object.entries(botFaces.get()).flatMap(([id, face]) => (face.look ? [[id, face.look]] : []))
  disk?.setItem(LOOKS_KEY, JSON.stringify(Object.fromEntries(looks)))
})

export function loadBotFace(model: AppModel, taskId: string): Promise<void> {
  return model.client.request<BotFace>("bots.avatar" as never, { taskId }).then(
    (face) => botFaces.set({ ...botFaces.get(), [taskId]: face }),
    () => botFaces.set({ [taskId]: { images: {} }, ...botFaces.get() }),
  )
}

const ROVE_HOME = /(^|[\\/]bots[\\/])rove$/
export const isRoveBot = (task: Pick<TaskRow, "repo">): boolean => ROVE_HOME.test(task.repo)

export const BOT_WAKE = "[wake] "
const BOT_CHECKIN = "[check-in] "
export const BOT_QUIET = "[quiet]"
export const botCheckin = (text: string): boolean => text.includes(BOT_CHECKIN)
export const BOT_ROUTINE_TAG = "bot"
export const botHidden = (entry: { role: string; text: string; tools?: readonly unknown[] }): boolean =>
  entry.role === "user"
    ? entry.text.startsWith(BOT_WAKE) || botCheckin(entry.text)
    : entry.role === "assistant" && entry.text.trim() === BOT_QUIET && (entry.tools?.length ?? 0) === 0

const spoke = (entry: Entry): boolean =>
  entry.role === "assistant" && entry.text.trim() !== "" && entry.text.trim() !== BOT_QUIET

export function dropSilentCheckins(entries: readonly Entry[]): Entry[] {
  const out: Entry[] = []
  let turn: Entry[] | null = null
  const close = () => {
    if (turn?.some(spoke)) out.push(...turn)
    turn = null
  }
  for (const entry of entries) {
    if (entry.role === "user") close()
    if (entry.role === "user" && botCheckin(entry.text)) turn = [entry]
    else if (turn) turn.push(entry)
    else out.push(entry)
  }
  close()
  return out
}

export const isBot = (task: Pick<TaskRow, "connector"> | null | undefined): boolean => task?.connector === "bot"
export const botById = (tasks: readonly TaskRow[], id: string): TaskRow | undefined =>
  tasks.find((task) => isBot(task) && task.repo.replace(/\\/g, "/").endsWith(`/bots/${id}`))
export const botTab = (tabs: readonly { readonly id: string; readonly kind: string }[]): string =>
  tabs.find((tab) => tab.kind === "engine")?.id ?? "tab-1"

export function botAction(kind: string | undefined, asks = 0): BotAction {
  if (asks > 0 || kind === "needs-input") return "waiting"
  return kind === "running" ? "working" : kind === "unseen" ? "done" : "idle"
}

export function botAttentionLabel(status: RowStatus | undefined): string {
  switch (status?.reason) {
    case "rate_limited":
      return t(status.autoResumes ? "bots.autoResume" : "inbox.state.rateLimited")
    case "dead":
      return t("inbox.state.dead")
    case "restored":
      return t("inbox.state.restored")
    case "delete_failed":
      return t("bots.deleteFailed")
    default:
      return t("inbox.state.error")
  }
}

export function botTrouble(task: TaskRow, status = task.rowStatus): string | undefined {
  if (status?.kind !== "attention" && task.status !== "error") return undefined
  switch (status?.reason) {
    case "rate_limited":
      return t(status.autoResumes ? "bots.troubleUsageResumes" : "bots.troubleUsage")
    case "dead":
      return t("bots.troubleStopped")
    case "restored":
      return t("bots.troubleRestored")
    case "delete_failed":
      return t("bots.troubleDelete")
    default:
      return t("bots.troubleFailed")
  }
}

export function botMood(task: TaskRow, asks = 0, status = task.rowStatus): BotAction {
  const action = botAction(status?.kind, asks)
  return action === "done" || (action === "working" && task.botSaid?.quiet) ? "idle" : action
}

const botUnread = (task: TaskRow, asks = 0, status = task.rowStatus): boolean =>
  botAction(status?.kind, asks) === "done" && task.botSaid?.fresh === true

export type BotLine = {
  readonly kind: "waiting" | "working" | "said" | "none"
  readonly text: string
  readonly trouble: string | undefined
  readonly unread: boolean
}

export function botLine(task: TaskRow, asks = 0, status = task.rowStatus): BotLine {
  const mood = botMood(task, asks, status)
  const base = { trouble: botTrouble(task, status), unread: botUnread(task, asks, status) }
  if (mood === "waiting" || mood === "working") return { kind: mood, text: t(`bots.${mood}`), ...base }
  const said = task.botSaid?.text
  if (!said) return { kind: "none", text: "", ...base }
  return { kind: "said", text: task.botSaid?.from === "you" ? t("bots.saidYou", { text: said }) : said, ...base }
}

export function botStateLabel(task: TaskRow, asks = 0, status = task.rowStatus): string {
  if (status?.kind === "busy" && status.reason === "deleting") return t("bots.deleting")
  const line = botLine(task, asks, status)
  return line.kind === "waiting" || line.kind === "working" ? line.text : (line.trouble ?? "")
}

export type BotLaptop = "mac" | "windows"

export function botLaptop(task: Pick<TaskRow, "repo"> & { id?: string }): BotLaptop {
  let seed = 2166136261
  for (const ch of task.id ?? task.repo) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619)
  return Math.imul(seed ^ (seed >>> 16), 0x85ebca6b) < 0 ? "mac" : "windows"
}

export function botBuiltinIndex(task: Pick<TaskRow, "repo">): 0 | 1 {
  if (ROVE_HOME.test(task.repo)) return 1
  let sum = 0
  for (const ch of task.repo) sum = (sum * 31 + ch.charCodeAt(0)) >>> 0
  return (sum % AVATARS.length) as 0 | 1
}

export function botAvatar(task: Pick<TaskRow, "repo">, action: BotAction | "workingStill" = "idle"): string {
  return AVATARS[botBuiltinIndex(task)][action]
}

export function botFamily(bot: TaskRow, tasks: readonly TaskRow[]): TaskRow[] {
  const ids = new Set([bot.id])
  const out: TaskRow[] = []
  for (let grew = true; grew; ) {
    grew = false
    for (const task of tasks) {
      if (ids.has(task.id)) continue
      const fromParent = task.parentTaskId !== undefined && ids.has(task.parentTaskId)
      const fromDispatcher = task.dispatcherTaskId !== undefined && ids.has(task.dispatcherTaskId)
      if (!fromParent && !fromDispatcher) continue
      ids.add(task.id)
      out.push(task)
      grew = true
    }
  }
  return out
}

export function botOwners(tasks: readonly TaskRow[]): Map<string, TaskRow> {
  const owners = new Map<string, TaskRow>()
  for (const bot of tasks) {
    if (!isBot(bot) || bot.archived) continue
    owners.set(bot.id, bot)
    for (const row of botFamily(bot, tasks)) owners.set(row.id, bot)
  }
  return owners
}

export type WorkerLiveMap = Readonly<Record<string, { readonly compacting?: boolean } | null | undefined>>

const RUNNING_FALLBACK: RowStatus = { kind: "running", since: 0 }
const ERROR_FALLBACK: RowStatus = { kind: "attention", reason: "error", since: 0 }

export const isUnmergedPr = (pr: TaskRowPr | null | undefined): boolean =>
  pr != null && pr.lifecycle !== "merged" && pr.lifecycle !== "closed"

export function isWorkerCompacting(row: TaskRow, live?: WorkerLiveMap): boolean {
  if (!live) return false
  const prefix = `${row.id}/`
  for (const [key, entry] of Object.entries(live)) {
    if (key.startsWith(prefix) && entry?.compacting === true) return true
  }
  return false
}

export function isLivingWorker(row: TaskRow): boolean {
  if (row.archived || row.deleting) return false
  if (row.status === "done" || row.status === "canceled") return false
  return true
}

export function isWorkerRunning(row: TaskRow, live?: WorkerLiveMap): boolean {
  if (row.rowStatus?.kind === "running") return true
  if (row.rowStatus?.kind === "busy" && row.rowStatus.reason !== "deleting") return true
  return isWorkerCompacting(row, live)
}

export function isWorkerError(row: TaskRow): boolean {
  return row.rowStatus?.kind === "attention" || row.status === "error"
}

export function isWorkerWaiting(row: TaskRow): boolean {
  return row.rowStatus?.kind === "needs-input"
}

export function isActiveWorker(row: TaskRow, live?: WorkerLiveMap): boolean {
  return isLivingWorker(row) && isWorkerRunning(row, live)
}

export function isStoppedWorker(row: TaskRow, live?: WorkerLiveMap): boolean {
  if (!isLivingWorker(row)) return false
  if (isWorkerRunning(row, live) || isWorkerError(row) || isWorkerWaiting(row)) return false
  if (row.pr?.lifecycle === "merged") return false
  return true
}

export function workerGlyphStatus(row: TaskRow, live?: WorkerLiveMap): RowStatus | undefined {
  if (isWorkerCompacting(row, live) && row.rowStatus?.kind !== "running") return RUNNING_FALLBACK
  if (row.status === "error" && row.rowStatus?.kind !== "attention" && !isWorkerRunning(row, live))
    return ERROR_FALLBACK
  return row.rowStatus
}

export function workerPrNumber(row: TaskRow): number | undefined {
  return row.pr?.number ?? row.sessionPrs?.find((pr) => isUnmergedPr(pr) && pr.number !== undefined)?.number
}

export function botActiveWorkers(bot: TaskRow, tasks: readonly TaskRow[], live?: WorkerLiveMap): TaskRow[] {
  return botFamily(bot, tasks).filter((row) => isActiveWorker(row, live))
}

export interface BotPanelWorkers {
  readonly family: TaskRow[]
  readonly active: TaskRow[]
  readonly needs: TaskRow[]
  readonly stopped: TaskRow[]
  readonly finished: TaskRow[]
}

export const RECENT_REPORT_MS = 24 * 60 * 60 * 1000

function reportedRecently(row: TaskRow, now: number): boolean {
  if (row.archived || row.deleting || row.status === "canceled" || !row.report?.summary.trim()) return false
  return now - Date.parse(row.report.at) < RECENT_REPORT_MS
}

export function botPanelWorkers(
  bot: TaskRow,
  tasks: readonly TaskRow[],
  gates: readonly GateRow[] | undefined,
  live?: WorkerLiveMap,
  now = Date.now(),
): BotPanelWorkers {
  const family = botFamily(bot, tasks)
  const gateTaskIds = new Set(openAsks(bot, tasks, gates).map((gate) => gate.taskId))
  const active: TaskRow[] = []
  const needs: TaskRow[] = []
  const stopped: TaskRow[] = []
  const finished: TaskRow[] = []
  for (const row of family) {
    if (isActiveWorker(row, live)) active.push(row)
    else if (isLivingWorker(row) && isWorkerError(row)) needs.push(row)
    else if (isLivingWorker(row) && isWorkerWaiting(row) && !gateTaskIds.has(row.id)) needs.push(row)
    else if (reportedRecently(row, now)) finished.push(row)
    else if (isStoppedWorker(row, live)) stopped.push(row)
  }
  finished.sort((a, b) => Date.parse(b.report?.at ?? "") - Date.parse(a.report?.at ?? ""))
  return { family, active, needs, stopped, finished }
}

export const WORKER_HOLD_MS = 2500

export interface WorkerHoldState {
  readonly initialized: boolean
  readonly seenActive: ReadonlySet<string>
  readonly heldUntil: Readonly<Record<string, number>>
}

export const EMPTY_WORKER_HOLD: WorkerHoldState = {
  initialized: false,
  seenActive: new Set(),
  heldUntil: {},
}

export interface WorkerHoldStep {
  readonly state: WorkerHoldState
  readonly visible: TaskRow[]
  readonly visibleIds: ReadonlySet<string>
  readonly arrived: readonly string[]
  readonly nextExpiry: number | null
}

function canHoldWorker(row: TaskRow): boolean {
  return isLivingWorker(row) && row.pr?.lifecycle !== "merged" && !isWorkerWaiting(row) && !isWorkerError(row)
}

export function stepWorkerHold(
  prev: WorkerHoldState,
  activeRows: readonly TaskRow[],
  family: readonly TaskRow[],
  now: number,
  holdMs = WORKER_HOLD_MS,
): WorkerHoldStep {
  const activeIds = new Set(activeRows.map((row) => row.id))
  const familyById = new Map(family.map((row) => [row.id, row]))
  const heldUntil: Record<string, number> = {}
  let nextExpiry: number | null = null

  for (const id of prev.seenActive) {
    if (activeIds.has(id)) continue
    const row = familyById.get(id)
    if (!row || !canHoldWorker(row)) continue
    const deadline = prev.heldUntil[id] ?? now + holdMs
    if (deadline <= now) continue
    heldUntil[id] = deadline
    if (nextExpiry === null || deadline < nextExpiry) nextExpiry = deadline
  }

  const visibleIds = new Set<string>(activeIds)
  for (const id of Object.keys(heldUntil)) visibleIds.add(id)

  const arrived: string[] = []
  if (prev.initialized) {
    for (const id of activeIds) {
      if (!prev.seenActive.has(id)) arrived.push(id)
    }
  }

  return {
    state: { initialized: true, seenActive: visibleIds, heldUntil },
    visible: family.filter((row) => visibleIds.has(row.id)),
    visibleIds,
    arrived,
    nextExpiry,
  }
}

export function openAsks(bot: TaskRow, tasks: readonly TaskRow[], gates: readonly GateRow[] | undefined): GateRow[] {
  const ids = new Set([bot.id, ...botFamily(bot, tasks).map((row) => row.id)])
  return (gates ?? []).filter((gate) => gate.status === "open" && ids.has(gate.taskId))
}

export const botNeedsCount = (bot: TaskRow, tasks: readonly TaskRow[], gates: readonly GateRow[] | undefined): number =>
  openAsks(bot, tasks, gates).length + botPanelWorkers(bot, tasks, gates).needs.length

export const BOT_NEW_MS = 2600
export const freshBots = createStore<ReadonlySet<string>>(new Set())
const liveBot = (task: TaskRow): boolean => isBot(task) && !task.archived
export const botGone = (model: AppModel, taskId: string): boolean =>
  !(model.tasks.get()?.tasks ?? []).some((task) => task.id === taskId && liveBot(task))

const watched = new WeakSet<AppModel>()

export function watchNewBots(model: AppModel): void {
  if (watched.has(model)) return
  watched.add(model)
  let known: Set<string> | null = null
  const read = () => {
    const payload = model.tasks.get()
    if (!payload) return
    const now = new Set(payload.tasks.filter(liveBot).map((task) => task.id))
    const arrived = known ? [...now].filter((id) => !known?.has(id)) : []
    known = now
    if (arrived.length === 0) return
    freshBots.set(new Set([...freshBots.get(), ...arrived]))
    window.setTimeout(
      () => freshBots.set(new Set([...freshBots.get()].filter((id) => !arrived.includes(id)))),
      BOT_NEW_MS,
    )
  }
  read()
  model.tasks.subscribe(read)
}
