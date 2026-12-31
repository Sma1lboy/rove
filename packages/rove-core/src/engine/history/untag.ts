import type { Message } from "@sma1lboy/rove-core/types/engine.ts"
import { messageTag, withoutTag } from "../../cards/react.ts"

export function untagged(message: Message): Message {
  if (message.role !== "user") return message
  const at = message.blocks.findIndex((block) => block.type === "text")
  const block = message.blocks[at]
  const tag = block?.type === "text" ? messageTag(block.text) : undefined
  if (block?.type !== "text" || !tag) return message
  const text = withoutTag(block.text)
  return { ...message, tag, blocks: message.blocks.map((b, i) => (i === at ? { ...block, text } : b)) }
}
