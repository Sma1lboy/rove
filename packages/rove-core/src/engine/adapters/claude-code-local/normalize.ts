import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import type { ContentBlock } from "@sma1lboy/rove-core/types/content.ts"

export function normalizeClaudeContent(content: unknown): ContentBlock[] {
  if (typeof content === "string") {
    return content.length > 0 ? [{ type: "text", text: content }] : []
  }
  if (!Array.isArray(content)) return []

  const out: ContentBlock[] = []
  for (const block of content) {
    if (typeof block === "string") {
      if (block.length > 0) out.push({ type: "text", text: block })
      continue
    }
    if (!block || typeof block !== "object") continue
    const b = block as Record<string, unknown>

    if (b.type === "text" && typeof b.text === "string") {
      out.push({ type: "text", text: b.text })
      continue
    }

    if (b.type === "tool_use") {
      out.push({
        type: "tool_call",
        callId: typeof b.id === "string" ? b.id : "",
        name: typeof b.name === "string" ? b.name : "",
        input: b.input,
      })
      continue
    }

    if (b.type === "image") {
      const image = claudeImage(b)
      if (image) out.push(image)
      continue
    }

    if (b.type === "tool_result") {
      const callId = typeof b.tool_use_id === "string" ? b.tool_use_id : ""
      const parts = Array.isArray(b.content) ? b.content : []
      const images = parts.flatMap((part) => {
        const image = claudeImage(part)
        return image ? [{ ...image, callId }] : []
      })
      out.push({
        type: "tool_result",
        callId,
        output: images.length > 0 ? parts.filter((part) => !claudeImage(part)) : b.content,
        isError: b.is_error === true,
      })
      out.push(...images)
      continue
    }

    if (b.type === "thinking" && typeof b.thinking === "string") {
      out.push({ type: "thinking", text: b.thinking })
    }
  }
  return out
}

function claudeImage(block: unknown): ContentBlock | null {
  if (!isObject(block) || block.type !== "image" || !isObject(block.source)) return null
  const { type, media_type, data } = block.source
  if (type !== "base64" || typeof media_type !== "string" || typeof data !== "string") return null
  return { type: "image", mediaType: media_type, data }
}
