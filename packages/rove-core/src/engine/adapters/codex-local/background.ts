import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import type { BackgroundCommand, Message } from "@sma1lboy/rove-core/types/engine.ts"

const STILL_RUNNING = /^Process running with session ID (\S+)$/m

export function codexBackgroundCommands(messages: readonly Message[]): BackgroundCommand[] {
  const calls = new Map<string, string>()
  const found = new Map<string, BackgroundCommand>()
  const ended = new Set<string>()
  for (const { blocks, timestamp } of messages) {
    for (const block of blocks) {
      if (block.type === "tool_call" && isObject(block.input)) {
        const command = block.input.cmd ?? block.input.command
        if (typeof command === "string") calls.set(block.callId, command)
      } else if (block.type === "tool_result") {
        const id = typeof block.output === "string" ? STILL_RUNNING.exec(block.output)?.[1] : undefined
        const command = calls.get(block.callId)
        if (!id) ended.add(block.callId)
        else if (command !== undefined)
          found.set(block.callId, { id, command, startedAt: timestamp, status: "running" })
      }
    }
  }
  return [...found].map(([call, row]) => (ended.has(call) ? { ...row, status: "completed" as const } : row))
}
