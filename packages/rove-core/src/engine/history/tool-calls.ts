import { stat } from "node:fs/promises"
import { sessionProtocol } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { protocolEntry, supportsStructuredHistory } from "@sma1lboy/rove-core/engine/core/registry.ts"
import type { Message } from "@sma1lboy/rove-core/types/engine.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"

const MAX_MESSAGES = 200
const READ_BYTES = 8 * 1024 * 1024

export interface NamedToolCall {
  readonly at: number
  readonly callId: string
  readonly input: unknown
}

export interface ToolCallEnd {
  readonly at: number
  readonly failed: boolean
  readonly declined: boolean
}

export interface ToolCallQuery {
  readonly words: readonly string[]
  readonly cwd: string
  readonly activeSince: number
  readonly since: number
  readonly until: number
}

async function messagesNaming(
  vendor: VendorId,
  sessionId: string,
  { words, cwd, activeSince }: Pick<ToolCallQuery, "words" | "cwd" | "activeSince">,
): Promise<readonly Message[]> {
  if (!supportsStructuredHistory(sessionProtocol(vendor))) return []
  const reader = protocolEntry(vendor).history
  const path = await reader.transcriptPath(sessionId, cwd)
  if (path && (await stat(path)).mtimeMs < activeSince) return []
  return reader.readHistoryWindow
    ? (
        await reader.readHistoryWindow(sessionId, {
          limit: MAX_MESSAGES,
          readBudget: READ_BYTES,
          match: words.map((word) => word.toLowerCase()),
        })
      ).messages
    : await reader.readHistory(sessionId)
}

export async function toolCallsNaming(
  vendor: VendorId,
  sessionId: string,
  { since, until, ...query }: ToolCallQuery,
): Promise<readonly NamedToolCall[]> {
  const messages = await messagesNaming(vendor, sessionId, query)
  return messages.flatMap((message) => {
    const at = Date.parse(message.timestamp)
    if (!(at >= since && at <= until)) return []
    return message.blocks.flatMap((block) =>
      block.type === "tool_call" ? [{ at, callId: block.callId, input: block.input }] : [],
    )
  })
}

export async function toolCallEnd(
  vendor: VendorId,
  sessionId: string,
  { callId, cwd }: { readonly callId: string; readonly cwd: string },
): Promise<ToolCallEnd | null> {
  if (!callId) return null
  for (const message of await messagesNaming(vendor, sessionId, { words: [callId], cwd, activeSince: 0 }))
    for (const block of message.blocks)
      if (block.type === "tool_result" && block.callId === callId)
        return { at: Date.parse(message.timestamp), failed: block.isError, declined: block.declined === true }
  return null
}
