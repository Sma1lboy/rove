import type { GateRow, TaskRow } from "rove-bridge/protocol"
import type { AppModel } from "./model.ts"
import { createStore } from "./store.ts"
import { reducedMotion } from "./ui.ts"

export type BotAction = "idle" | "working" | "waiting" | "done"

const AVATARS: Record<BotAction, string>[] = [
  {
    idle: new URL("./bot-avatars/1.png", import.meta.url).href,
    working: new URL("./bot-avatars/1-working.webp", import.meta.url).href,
    waiting: new URL("./bot-avatars/1-waiting.webp", import.meta.url).href,
    done: new URL("./bot-avatars/1-done.webp", import.meta.url).href,
  },
  {
    idle: new URL("./bot-avatars/2.png", import.meta.url).href,
    working: new URL("./bot-avatars/2-working.webp", import.meta.url).href,
    waiting: new URL("./bot-avatars/2-waiting.webp", import.meta.url).href,
    done: new URL("./bot-avatars/2-done.webp", import.meta.url).href,
  },
]

export const HAIRS = ["short", "long", "bob", "twin", "spiky", "pony", "curly"] as const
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

export interface BotFace {
  readonly images: Partial<Record<BotAction, string>>
  readonly look?: BotLook
  readonly off?: readonly string[]
}

export const botPart = (name: string): string => new URL(`./bot-avatars/parts/${name}.webp`, import.meta.url).href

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
const BOT_QUIET = "[quiet]"
export const botHidden = (entry: { role: string; text: string }): boolean =>
  entry.role === "user"
    ? entry.text.startsWith(BOT_WAKE) || entry.text.includes(BOT_CHECKIN)
    : entry.role === "assistant" && entry.text.trim() === BOT_QUIET

export const isBot = (task: Pick<TaskRow, "connector"> | null | undefined): boolean => task?.connector === "bot"
export const botTab = (tabs: readonly { readonly id: string; readonly kind: string }[]): string =>
  tabs.find((tab) => tab.kind === "engine")?.id ?? "tab-1"

export function botAction(kind: string | undefined, asks = 0): BotAction {
  if (asks > 0 || kind === "needs-input") return "waiting"
  return kind === "running" ? "working" : kind === "unseen" ? "done" : "idle"
}

export function botBuiltinIndex(task: Pick<TaskRow, "repo">): 0 | 1 {
  if (ROVE_HOME.test(task.repo)) return 1
  let sum = 0
  for (const ch of task.repo) sum = (sum * 31 + ch.charCodeAt(0)) >>> 0
  return (sum % AVATARS.length) as 0 | 1
}

export function botAvatar(task: Pick<TaskRow, "repo">, action: BotAction = "idle"): string {
  const set = AVATARS[botBuiltinIndex(task)] as Record<BotAction, string>
  return set[reducedMotion() ? "idle" : action]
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

export function isActiveWorker(row: TaskRow): boolean {
  if (row.archived || row.deleting) return false
  if (row.status === "done" || row.status === "canceled") return false
  if (row.pr?.lifecycle === "merged" && row.rowStatus?.kind !== "running") return false
  return true
}

export function botActiveWorkers(bot: TaskRow, tasks: readonly TaskRow[]): TaskRow[] {
  return botFamily(bot, tasks).filter(isActiveWorker)
}

export function openAsks(bot: TaskRow, tasks: readonly TaskRow[], gates: readonly GateRow[] | undefined): GateRow[] {
  const ids = new Set([bot.id, ...botFamily(bot, tasks).map((row) => row.id)])
  return (gates ?? []).filter((gate) => gate.status === "open" && ids.has(gate.taskId))
}

const BOT_NEW_MS = 2600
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
