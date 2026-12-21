import { isObject } from "@sma1lboy/rove-core/lib/pure/is-object.ts"
import type { ContentBlock } from "@sma1lboy/rove-core/types/engine.ts"

export function isSyntheticClaudeRecord(record: Record<string, unknown>): boolean {
  return record.isMeta === true || record.isCompactSummary === true || record.type === "api-request-blob"
}

export function claudeImageSources(record: Record<string, unknown>): ContentBlock[] | null {
  if (record.isMeta !== true || !isObject(record.message)) return null
  const content = record.message.content
  if (!Array.isArray(content) || content.length === 0) return null
  const out: ContentBlock[] = []
  for (const block of content) {
    const text = isObject(block) && typeof block.text === "string" ? block.text.trim() : ""
    const path = /^\[Image: source: (.+)\]$/.exec(text)?.[1]
    if (!path) return null
    out.push({ type: "image", path })
  }
  return out
}

const SUGGESTION_PROMPT_PREFIX = "[SUGGESTION MODE:"

export function trackClaudeSideRequest(
  record: Record<string, unknown>,
  side: ReadonlySet<string>,
): ReadonlySet<string> {
  const uuid = record.uuid
  if (typeof uuid !== "string") return side
  const parent = record.parentUuid
  if ((typeof parent === "string" && side.has(parent)) || isSuggestionPrompt(record)) return new Set(side).add(uuid)
  return side
}

function isSuggestionPrompt(record: Record<string, unknown>): boolean {
  if (record.type !== "user" || !isObject(record.message)) return false
  const c = record.message.content
  const first = typeof c === "string" ? c : Array.isArray(c) && isObject(c[0]) ? c[0].text : undefined
  return typeof first === "string" && first.startsWith(SUGGESTION_PROMPT_PREFIX)
}

export function isClaudeCommandBreadcrumb(blocks: readonly ContentBlock[]): boolean {
  if (blocks.length === 0) return false
  for (const b of blocks) {
    if (b.type !== "text") return false
    const t = b.text.trim()
    if (!t.startsWith("<command-name>") && !t.startsWith("<command-message>") && !t.startsWith("<local-command")) {
      return false
    }
  }
  return true
}

export function isClaudeSystemReminder(block: ContentBlock): boolean {
  if (block.type !== "text") return false
  const t = block.text.trim()
  return t.startsWith("<system-reminder>") && t.endsWith("</system-reminder>")
}
