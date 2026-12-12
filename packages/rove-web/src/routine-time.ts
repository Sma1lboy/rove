import type { Automation } from "@sma1lboy/rove-core/automations/automation-run-core.ts"
import { isValidCron } from "@sma1lboy/rove-core/automations/cron-core.ts"
import type { TaskRow } from "rove-bridge/protocol"
import { BOT_ROUTINE_TAG, isBot } from "./bots.ts"
import type { BridgeClient } from "./bridge.ts"
import type { RoutinesReply } from "./routines-data.ts"

export function routineTime(routine: Automation, tasks: readonly TaskRow[]) {
  const { schedule, target } = routine
  if (routine.script || routine.tag === BOT_ROUTINE_TAG || !schedule || !isValidCron(schedule)) return null
  const match = /^(\d{1,2}) (\d{1,2}) (.+)$/.exec(schedule.trim().replace(/\s+/g, " "))
  if (!match) return null
  const taskId = target?.taskId ?? (routine.persistentSession ? routine.sessionTaskId : undefined)
  const bot = tasks.find((task) => task.id === taskId && isBot(task) && !task.archived && !task.deleting)
  if (!bot) return null
  const time = `${match[2]?.padStart(2, "0")}:${match[1]?.padStart(2, "0")}`
  return { routine, bot, time, schedule, days: match[3] }
}

export type RoutineTime = NonNullable<ReturnType<typeof routineTime>>

export function changedSchedule(current: RoutineTime, time: string): string | null {
  if (current.time === time || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null
  const [hour, minute] = time.split(":")
  return `${Number(minute)} ${Number(hour)} ${current.days}`
}

export async function saveRoutineTime(client: BridgeClient, current: RoutineTime, time: string) {
  const schedule = changedSchedule(current, time)
  if (!schedule) return false
  const { id, name, target, enabled } = current.routine
  const { automations } = await client.request<RoutinesReply>("routine.list")
  const latest = automations.find((row) => row.id === id)
  if (
    !latest ||
    latest.name !== name ||
    latest.enabled !== enabled ||
    latest.schedule !== current.schedule ||
    latest.target?.taskId !== target?.taskId ||
    latest.target?.tabId !== target?.tabId ||
    latest.persistentSession !== current.routine.persistentSession ||
    latest.sessionTaskId !== current.routine.sessionTaskId ||
    latest.tag === BOT_ROUTINE_TAG ||
    latest.script
  )
    return false
  await client.request("routine.update", { id, schedule })
  return true
}
