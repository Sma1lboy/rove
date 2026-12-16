import type { ScreenChatParser, ScreenMenu } from "../../../types/screen-chat.ts"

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

export const parseCodexScreen: ScreenChatParser = (rows) => {
  const lines = rows.map((row) =>
    row
      .map((run) => run.text)
      .join("")
      .trimEnd(),
  )
  while (lines.length && !lines.at(-1)) lines.pop()
  const menu = approval(lines)
  const busy = lastLine(lines, (line) => /\besc to interrupt\)/i.test(line))
  const working = busy >= 0 && !menu
  const status = working ? { text: lines[busy]?.replace(/^[•◦]\s*/, "").split(" (")[0] ?? "", working } : null
  const chat = { menu, working, status, blocks: [] }
  if (menu) return chat
  const prompt = lastLine(lines, (line) => /^›(?: |$)/.test(line))
  const end = working ? busy : prompt >= 0 ? prompt : lines.length
  const visible = lines.slice(0, end)
  const at = lastLine(visible, (line) => /^[■•›◦] /.test(line))
  const lead = visible[at]
  if (!lead || !/^[■•] /.test(lead)) return chat
  const parts = [lead.slice(2)]
  for (const line of visible.slice(at + 1)) {
    if (!line.startsWith("  ")) break
    parts.push(line.trim())
  }
  const text = parts.join(" ")
  if (lead.startsWith("■ ")) return { ...chat, error: text }
  if (!working || /^(Ran|Explored|Edited|Added|Deleted|Called|Running)\b/.test(text)) return chat
  return { ...chat, blocks: [{ kind: "text", parts: [{ kind: "para", inline: [{ text }] }] }] }
}
