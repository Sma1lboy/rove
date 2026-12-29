import { withoutReactions } from "@sma1lboy/rove-core/cards/react.ts"
import type { Message } from "@sma1lboy/rove-core/types/engine.ts"
import { type ReadOutputEnvelope, clipStrings } from "./read-output-page.ts"

const MAX_PAGES = 10

export interface FinalMessage {
  readonly index: number
  readonly at: string
  readonly text: string
}

function lastSaid(messages: readonly unknown[], bot: boolean): FinalMessage | null {
  for (const message of [...messages].reverse() as (Message & { readonly index: number })[]) {
    if (message.role !== "assistant") continue
    const raw = message.blocks.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("\n\n")
    const text = bot ? withoutReactions(raw) : raw
    if (text.trim()) return { index: message.index, at: message.timestamp, text: clipStrings(text) as string }
  }
  return null
}

export async function readFinalMessage(
  newest: ReadOutputEnvelope,
  older: (cursor: string) => Promise<ReadOutputEnvelope>,
  { bot = false }: { bot?: boolean } = {},
): Promise<FinalMessage | null> {
  let page = newest
  for (let n = 1; ; n++) {
    const found = lastSaid(page.history?.messages ?? [], bot)
    if (found || !page.olderCursor || n >= MAX_PAGES) return found
    page = await older(page.olderCursor)
  }
}
