import type { GateRow, TaskRow } from "rove-bridge/protocol"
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

export const BOT_WAKE = "[wake] "

export const isBot = (task: Pick<TaskRow, "connector"> | null | undefined): boolean => task?.connector === "bot"

export function botAction(kind: string | undefined, asks = 0): BotAction {
  if (asks > 0 || kind === "needs-input") return "waiting"
  return kind === "running" ? "working" : kind === "unseen" ? "done" : "idle"
}

export function botAvatar(task: Pick<TaskRow, "repo">, action: BotAction = "idle"): string {
  let sum = 0
  for (const ch of task.repo) sum = (sum * 31 + ch.charCodeAt(0)) >>> 0
  const set = AVATARS[sum % AVATARS.length] as Record<BotAction, string>
  return set[reducedMotion() ? "idle" : action]
}

export function botFamily(bot: TaskRow, tasks: readonly TaskRow[]): TaskRow[] {
  const ids = new Set([bot.id])
  const out: TaskRow[] = []
  for (let grew = true; grew; ) {
    grew = false
    for (const task of tasks) {
      if (ids.has(task.id) || !task.parentTaskId || !ids.has(task.parentTaskId)) continue
      ids.add(task.id)
      out.push(task)
      grew = true
    }
  }
  return out
}

export function openAsks(bot: TaskRow, tasks: readonly TaskRow[], gates: readonly GateRow[] | undefined): GateRow[] {
  const ids = new Set([bot.id, ...botFamily(bot, tasks).map((row) => row.id)])
  return (gates ?? []).filter((gate) => gate.status === "open" && ids.has(gate.taskId))
}
