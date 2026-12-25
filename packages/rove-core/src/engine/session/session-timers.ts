import { nextCronAfter } from "@sma1lboy/rove-daemon/daemon/automations/cron.ts"
import type { Message } from "../../types/engine.ts"
import type { VendorId } from "../../types/vendor.ts"
import { sessionProtocol } from "../core/engine-presets.ts"
import { protocolEntry } from "../core/registry.ts"

const TIMER_TOOLS = ["CronCreate", "CronDelete", "ScheduleWakeup"]
const READ_BYTES = 8 * 1024 * 1024

export function timersWaiting(messages: readonly Message[], since: number, now: number): boolean {
  const results = new Map<string, string>()
  const calls: { at: number; name: string; callId: string; input: Record<string, unknown> }[] = []
  for (const { timestamp, blocks } of messages)
    for (const block of blocks) {
      if (block.type === "tool_result") results.set(block.callId, JSON.stringify(block.output ?? ""))
      else if (block.type === "tool_call" && TIMER_TOOLS.includes(block.name))
        calls.push({
          at: Date.parse(timestamp),
          name: block.name,
          callId: block.callId,
          input: (block.input ?? {}) as Record<string, unknown>,
        })
    }
  const dropped = calls.flatMap(({ name, input }) => (name === "CronDelete" && input.id ? [String(input.id)] : []))
  const wake = calls.findLast(({ name }) => name === "ScheduleWakeup")
  if (wake && wake.at >= since && !wake.input.stop && wake.at + Number(wake.input.delaySeconds) * 1000 > now)
    return true
  return calls.some(({ at, name, callId, input }) => {
    if (name !== "CronCreate" || !(at >= since)) return false
    const result = results.get(callId) ?? ""
    if (dropped.some((id) => result.includes(id))) return false
    if (input.recurring !== false) return true
    try {
      return nextCronAfter(String(input.cron), at) > now
    } catch {
      return false
    }
  })
}

export async function sessionTimers(vendor: string, sessionId: string, since: number): Promise<boolean> {
  if (sessionProtocol(vendor) !== "claude") return false
  const reader = protocolEntry("claude" as VendorId).history
  const messages = reader.readHistoryWindow
    ? (
        await reader.readHistoryWindow(sessionId, {
          limit: 400,
          readBudget: READ_BYTES,
          match: TIMER_TOOLS.map((name) => name.toLowerCase()),
        })
      ).messages
    : await reader.readHistory(sessionId)
  return timersWaiting(messages, since, Date.now())
}
