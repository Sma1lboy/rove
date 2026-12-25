import type { ScreenChatParser, ScreenMenu, ScreenRow } from "../../../types/screen-chat.ts"
import { RULE, textOf } from "../claude-code-local/screen-chat-menu.ts"
import { partsOf } from "../claude-code-local/screen-chat.ts"

function lastLine(lines: readonly string[], matches: (line: string) => boolean): number {
  for (let i = lines.length - 1; i >= 0; i--) if (matches(lines[i] ?? "")) return i
  return -1
}

function approval(lines: string[]): ScreenMenu | null {
  if (lines.at(-1)?.trim() !== "Press enter to confirm or esc to cancel") return null
  const start = lastLine(lines, (line) => line.startsWith("  Would you like to "))
  if (start < 0) return null
  const gap = lines.indexOf("", start)
  if (gap < 0) return null
  const title = lines
    .slice(start, gap)
    .map((line) => line.trim())
    .join(" ")
  if (!/^Would you like to (run the following command|make the following edits)\?$/.test(title)) return null
  const choices = lines.findIndex((line, i) => i > gap && /^[› ] 1\. Yes, proceed \(y\)$/.test(line))
  if (choices < 0 || !lines.slice(choices).some((line) => line.startsWith("› "))) return null
  const deny = lines
    .slice(choices)
    .join("\n")
    .replace(/\n {5}/g, " ")
    .split("\n")
    .find((line) => /^[› ] \d\. No, and tell Codex what to do differently \(esc\)$/.test(line))
  const allow = lines[choices]
  if (!allow || !deny) return null
  const body = lines
    .slice(gap, choices)
    .filter((line) => line.trim())
    .map((line) => line.slice(2))
  if (!body.length || body.some((line) => line.includes("…"))) return null
  return {
    title,
    body,
    options: [
      { label: allow.slice(5, -4), keys: "y" },
      { label: deny.slice(5, -6), keys: "\x1b" },
    ],
  }
}

const WORKING = /^[•◦] .+ \((?:\d+[hms] ?)+ • esc to interrupt\)/
const FOOTER_WORKING = /^(?: {2}|.* · )esc to interrupt(?: {2}|$)/
const PROMPT = /^›(?: |$)/
const REPLY_TOP = /^ {2}[^\s└│]/
const highlighted = (row: ScreenRow): boolean => row.every((run) => run.fg !== undefined || run.text.trim() === "")
const divides = (line: string): boolean => line === "" || RULE.test(line)

function statusLine(lines: readonly string[]): number {
  const at = lastLine(lines, (line) => WORKING.test(line))
  if (at < 0) return -1
  const next = lines.findIndex((line, i) => i > at && /^[•›]/.test(line))
  return lines.slice(at + 1, next < 0 ? undefined : next).some((line) => REPLY_TOP.test(line)) ? -1 : at
}

function footerWorking(lines: readonly string[], prompt: number): boolean {
  if (prompt < 0 || !FOOTER_WORKING.test(lines.at(-1) ?? "")) return false
  return lines.slice(prompt + 1, -1).some(divides)
}

function replyStart(rows: readonly ScreenRow[], lines: readonly string[]): number {
  const lead = lastLine(lines, (line) => /^[■•›◦] /.test(line))
  if (lead >= 0 && !PROMPT.test(lines[lead] ?? "")) return lead
  const gap = lead < 0 ? 0 : lines.indexOf("", lead)
  if (lead > 0 || gap < 0) return -1
  const top = lines.findIndex((line, i) => i >= gap && line !== "")
  return REPLY_TOP.test(lines[top] ?? "") && !rows[top]?.some((run) => run.bg) ? top : -1
}

export const parseCodexScreen: ScreenChatParser = (rows) => {
  const lines = rows.map((row) => textOf(row).trimEnd())
  while (lines.length && !lines.at(-1)) lines.pop()
  const menu = approval(lines)
  const prompt = lastLine(lines, (line) => PROMPT.test(line))
  const busy = statusLine(lines)
  const working = !menu && (busy >= 0 || footerWorking(lines, prompt))
  const status = working ? { text: lines[busy]?.slice(2).split(" (")[0] ?? "", working } : null
  const chat = { menu, working, status, blocks: [] }
  if (menu) return chat
  let end = busy >= 0 ? busy : prompt >= 0 ? prompt : lines.length
  while (end > 0 && divides(lines[end - 1] ?? "")) end--
  const visible = lines.slice(0, end)
  const at = replyStart(rows, visible)
  const lead = visible[at]
  if (lead === undefined || lead.startsWith("◦ ")) return chat
  const first = visible.slice(at)
  const text = first
    .slice(0, first.includes("") ? first.indexOf("") : undefined)
    .map((line) => line.slice(2).trim())
    .join(" ")
  if (lead.startsWith("■ ")) return { ...chat, error: text }
  if (!working || (lead.startsWith("• ") && /^(Ran|Explored|Edited|Added|Deleted|Called|Running)\b/.test(text)))
    return chat
  return { ...chat, blocks: [{ kind: "text", parts: partsOf(rows.slice(at, end), highlighted) }] }
}
