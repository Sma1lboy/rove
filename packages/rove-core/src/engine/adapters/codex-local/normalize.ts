import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import type { ContentBlock } from "@sma1lboy/rove-core/types/content.ts"

const IMAGE_WRAPPER = /^(<image name=[^>]*>|<\/image>)$/
const DATA_URL = /^data:(image\/[\w.+-]+);base64,(.+)$/s

export function codexImage(item: unknown): ContentBlock | null {
  if (!isObject(item) || item.type !== "input_image" || typeof item.image_url !== "string") return null
  const [, mediaType, data] = DATA_URL.exec(item.image_url) ?? []
  return mediaType && data ? { type: "image", mediaType, data } : null
}

export function normalizeCodexContent(raw: unknown): ContentBlock[] {
  if (typeof raw === "string") {
    return raw.length > 0 ? [{ type: "text", text: raw }] : []
  }
  if (!Array.isArray(raw)) return []
  const blocks: ContentBlock[] = []
  for (const item of raw) {
    if (typeof item === "string") {
      if (item.length > 0) blocks.push({ type: "text", text: item })
      continue
    }
    if (!isObject(item)) continue
    const t = typeof item.type === "string" ? (item.type as string) : undefined
    if (t === "input_text" || t === "output_text") {
      const text = typeof item.text === "string" ? (item.text as string) : ""
      if (text.length > 0 && !IMAGE_WRAPPER.test(text)) blocks.push({ type: "text", text })
      continue
    }
    if (t === "input_image") {
      const image = codexImage(item)
      if (image) blocks.push(image)
      continue
    }
    if (t) blocks.push({ type: "text", text: `[codex: ${t}]` })
  }
  return blocks
}
