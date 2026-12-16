import { appendFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { roveStateDir } from "../env.ts"
import type { Message, MessageVia } from "../types/engine.ts"

const KEEP = 2000
const TRIM_AT = KEEP * 2

export const inboundLogPath = (): string => join(roveStateDir(), "connectors", "inbound.jsonl")

const PASTED = /^\s*<pasted_content id="([^"]*)">\n([\s\S]*)\n<\/pasted_content id="\1">\s*$/
const key = (text: string): string => (text.match(PASTED)?.[2] ?? text).replace(/\s+/g, " ").trim()

export function recordInbound(prompt: string, via: MessageVia, file = inboundLogPath()): void {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  appendFileSync(file, `${JSON.stringify({ prompt: key(prompt), via })}\n`, { mode: 0o600 })
  const lines = readFileSync(file, "utf8").split("\n").filter(Boolean)
  if (lines.length > TRIM_AT) writeFileSync(file, `${lines.slice(-KEEP).join("\n")}\n`, { mode: 0o600 })
}

let cache: { file: string; mtimeMs: number; size: number; byPrompt: Map<string, MessageVia> } | null = null

function readInbound(file: string): Map<string, MessageVia> {
  const stat = statSync(file, { throwIfNoEntry: false })
  if (!stat) return new Map()
  if (cache?.file === file && cache.mtimeMs === stat.mtimeMs && cache.size === stat.size) return cache.byPrompt
  const byPrompt = new Map<string, MessageVia>()
  for (const line of readFileSync(file, "utf8").split("\n")) {
    try {
      const row = JSON.parse(line) as { prompt?: unknown; via?: MessageVia }
      if (typeof row.prompt === "string" && row.via && typeof row.via.text === "string")
        byPrompt.set(row.prompt, row.via)
    } catch {}
  }
  cache = { file, mtimeMs: stat.mtimeMs, size: stat.size, byPrompt }
  return byPrompt
}

export function withConnectorSources(messages: readonly Message[], file = inboundLogPath()): readonly Message[] {
  const byPrompt = readInbound(file)
  if (byPrompt.size === 0) return messages
  return messages.map((message) => {
    if (message.role !== "user" || message.blocks.some((b) => b.type !== "text")) return message
    const raw = message.blocks.map((b) => (b.type === "text" ? b.text : "")).join("\n\n")
    const text = raw.match(PASTED)?.[2] ?? raw
    const marker = text.match(/^\s*(\[Rove (mod|inbox) \S+ [a-f0-9-]+\])(?:\r?\n\r?\n|\s)/)
    if (marker) {
      const via = byPrompt.get(marker[1]!)
      if (via?.connector === "mod" && marker[2] === "mod")
        return { ...message, via: { ...via, text: text.slice(marker[0].length) } }
      if (via?.connector === "inbox" && marker[2] === "inbox") return { ...message, via }
    }
    const via = byPrompt.get(key(raw))
    return via && via.connector !== "mod" && via.connector !== "inbox" ? { ...message, via } : message
  })
}
