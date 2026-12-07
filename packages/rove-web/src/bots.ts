import type { GateRow, TaskRow } from "rove-bridge/protocol"
const AVATARS = [
  new URL("./bot-avatars/1.png", import.meta.url).href,
  new URL("./bot-avatars/2.png", import.meta.url).href,
]

export const BOT_WAKE = "[wake] "

export const isBot = (task: Pick<TaskRow, "connector"> | null | undefined): boolean => task?.connector === "bot"

export function botAvatar(task: Pick<TaskRow, "repo">): string {
  let sum = 0
  for (const ch of task.repo) sum = (sum * 31 + ch.charCodeAt(0)) >>> 0
  return AVATARS[sum % AVATARS.length] as string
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
