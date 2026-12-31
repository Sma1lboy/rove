import type { ContentBlock, Message } from "@sma1lboy/rove-core/types/engine.ts"
import { messageTag, splitTagged } from "../../cards/react.ts"
import { fromOwner } from "../headless/message-ids.ts"

export function untagged(message: Message): readonly Message[] {
  const opening = message.blocks.find((block) => block.type === "text")
  if (message.role !== "user" || opening?.type !== "text") return [message]
  if (!messageTag(opening.text) && fromOwner(opening.text)) return [message]
  let current: ContentBlock[] = []
  const sent: { tag?: string; blocks: ContentBlock[] }[] = [{ blocks: current }]
  for (const block of message.blocks) {
    if (block.type !== "text") {
      current.push(block)
      continue
    }
    for (const { tag, text } of splitTagged(block.text)) {
      if (tag) {
        current = sent.length === 1 && current.every((one) => one.type === "image") ? current.splice(0) : []
        sent.push({ tag, blocks: current })
      }
      current.push({ ...block, text })
    }
  }
  if (sent.length === 1) return [message]
  const { ref, ...rest } = message
  return sent
    .filter(({ blocks }) => blocks.length > 0)
    .map((one, i) => ({ ...rest, ...(ref && i === 0 ? { ref } : {}), ...one }))
}
