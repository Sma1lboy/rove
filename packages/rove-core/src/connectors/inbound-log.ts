import { appendFileSync, mkdirSync, readFileSync, statSync } from "node:fs"
import { dirname, join } from "node:path"
import { readParticipantPrompt } from "@sma1lboy/rove-daemon/daemon/contracts/participant-contracts.ts"
import { readGuestPrompt, readPageNotesPrompt } from "@sma1lboy/rove-daemon/daemon/contracts/relayed-contracts.ts"
import { writeTextAtomicSync } from "@sma1lboy/rove-daemon/daemon/infra/json-file.ts"
import { roveStateDir } from "../env.ts"
import { withLockSync } from "../orchestrator/index/lockfile.ts"
import type { Message, MessageVia } from "../types/engine.ts"

const KEEP = 2000
const TRIM_AT = KEEP * 2

export const inboundLogPath = (): string => join(roveStateDir(), "connectors", "inbound.jsonl")

const PASTED = /^\s*<pasted_content id="([^"]*)">\n([\s\S]*)\n<\/pasted_content id="\1">\s*$/
const key = (text: string): string => (text.match(PASTED)?.[2] ?? text).replace(/\s+/g, " ").trim()

export function recordInbound(prompt: string, via: MessageVia, file = inboundLogPath()): void {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  withLockSync(`${file}.lock`, () => {
    appendFileSync(file, `${JSON.stringify({ prompt: key(prompt), via })}\n`, { mode: 0o600 })
    const lines = readFileSync(file, "utf8").split("\n").filter(Boolean)
    if (lines.length > TRIM_AT) writeTextAtomicSync(file, `${lines.slice(-KEEP).join("\n")}\n`, 0o600)
  })
}

export const NOT_OWNER = "someone the owner allowed, not the owner"

const OTHER_ON_LARK = new RegExp(`^\\s*\\[Lark\\] (?:DM|group \\S+) from (\\S+) \\(${NOT_OWNER}\\)(?:\\r?\\n|$)`)
const OTHER_ON_WEIXIN = /^\s*\[WeChat from ([^\]\n]+)\]/

export function otherSender(text: string): string | null {
  const lark = OTHER_ON_LARK.exec(text)?.[1]
  if (lark) return `lark (${lark})`
  const weixin = OTHER_ON_WEIXIN.exec(text)?.[1]
  return weixin ? `weixin (${weixin})` : null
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

export function relayedVia(said: string): MessageVia | null {
  const text = said.match(PASTED)?.[2] ?? said
  const participant = readParticipantPrompt(text)
  if (participant) {
    const { id, name, text: words } = participant
    return { connector: "participant", participantId: id, owner: false, sender: name, text: words }
  }
  const guest = readGuestPrompt(text)
  if (guest)
    return { connector: "guest", owner: false, ...(guest.name ? { sender: guest.name } : {}), text: guest.text }
  const notes = readPageNotesPrompt(text)
  return notes ? { connector: "page", owner: false, sender: notes.title, text: notes.text } : null
}

export function withConnectorSources(messages: readonly Message[], file = inboundLogPath()): readonly Message[] {
  const byPrompt = readInbound(file)
  return messages.map((message) => {
    if (message.role !== "user") return message
    const raw = message.blocks.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n\n")
    const relayed = relayedVia(raw)
    if (relayed) return { ...message, via: relayed }
    if (byPrompt.size === 0 || message.blocks.some((b) => b.type !== "text")) return message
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
