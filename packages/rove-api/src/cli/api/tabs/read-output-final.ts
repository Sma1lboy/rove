import type { Message } from "@sma1lboy/rove-core/types/engine.ts"
import { type ReadOutputEnvelope, clipStrings } from "./read-output-page.ts"

const MAX_PAGES = 10

export interface FinalMessage {
  readonly index: number
  readonly at: string
  readonly text: string
}

function lastSaid(messages: readonly unknown[]): FinalMessage | null {
  for (const message of [...messages].reverse() as (Message & { readonly index: number })[]) {
    if (message.role !== "assistant") continue
    const text = message.blocks.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n\n")
    if (text.trim()) return { index: message.index, at: message.timestamp, text: clipStrings(text) as string }
  }
  return null
}

/** The last thing the engine said, paging back over tool calls; null when the pages looked at hold no reply. */
export async function readFinalMessage(
  newest: ReadOutputEnvelope,
  older: (cursor: string) => Promise<ReadOutputEnvelope>,
): Promise<FinalMessage | null> {
  let page = newest
  for (let n = 1; ; n++) {
    const found = lastSaid(page.history?.messages ?? [])
    if (found || !page.olderCursor || n >= MAX_PAGES) return found
    page = await older(page.olderCursor)
  }
}
