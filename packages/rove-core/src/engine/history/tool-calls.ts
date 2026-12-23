import { stat } from "node:fs/promises"
import { sessionProtocol } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { protocolEntry, supportsStructuredHistory } from "@sma1lboy/rove-core/engine/core/registry.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"

const MAX_MESSAGES = 200
const READ_BYTES = 8 * 1024 * 1024

export interface NamedToolCall {
  readonly at: number
  readonly input: unknown
}

export interface ToolCallQuery {
  readonly words: readonly string[]
  readonly cwd: string
  readonly since: number
  readonly until: number
}

export async function toolCallsNaming(
  vendor: VendorId,
  sessionId: string,
  { words, cwd, since, until }: ToolCallQuery,
): Promise<readonly NamedToolCall[]> {
  if (!supportsStructuredHistory(sessionProtocol(vendor))) return []
  const reader = protocolEntry(vendor).history
  const path = await reader.transcriptPath(sessionId, cwd)
  if (path && (await stat(path)).mtimeMs < since) return []
  const messages = reader.readHistoryWindow
    ? (
        await reader.readHistoryWindow(sessionId, {
          limit: MAX_MESSAGES,
          readBudget: READ_BYTES,
          match: words.map((word) => word.toLowerCase()),
        })
      ).messages
    : await reader.readHistory(sessionId)
  return messages.flatMap((message) => {
    const at = Date.parse(message.timestamp)
    if (!(at >= since && at <= until)) return []
    return message.blocks.flatMap((block) => (block.type === "tool_call" ? [{ at, input: block.input }] : []))
  })
}
