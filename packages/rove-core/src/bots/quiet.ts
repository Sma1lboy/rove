import { withoutReactions } from "../cards/react.ts"

export const BOT_WAKE = "[wake] "
export const BOT_CHECKIN = "[check-in] "
export const BOT_QUIET = "[quiet]"

export const saysQuiet = (text: string): boolean => withoutReactions(text).trim() === BOT_QUIET

export const withoutQuietLine = (text: string): string => text.replace(/\s*\n\s*\[quiet\]\s*$/, "")

const SKIP_NOTES = /^(?:\s*\[ROVE GATE g-\d+ skipped\][\s\S]*?\nThe owner skipped this question[^\n]*\s*)+/

export const withoutSkipNotes = (text: string): string => text.replace(SKIP_NOTES, "")

const HANDOFF = /^\s*<rove-handoff id="([0-9a-f-]{36})">[\s\S]*?<\/rove-handoff id="\1">\s*/

export const withoutHandoff = (text: string): string => text.replace(HANDOFF, "")

export const withoutEngineNotes = (text: string): string => withoutSkipNotes(withoutHandoff(text))

export const ROVE_SENT = /^\[ROVE (PEER|REPORT|WORKER|GATE|ROUTINE|CONTINUE)\b[^\]]*\] ?([\s\S]*)$/
export const ENGINE_NOTE = /^<([a-z][a-z0-9]*(?:-[a-z0-9]+)+)>([\s\S]*)<\/\1>$/

const FROM_ROVE = new Set(["peer", "report", "worker", "routine"])

export interface TurnEntry {
  readonly role: string
  readonly text: string
  readonly tools: { readonly length: number }
  readonly notice?: { readonly rove?: string }
  readonly scheduled?: true
}

export interface BotTurn<T> {
  readonly by: "rove" | "owner" | "unseen"
  readonly quiet: boolean
  readonly entries: readonly T[]
}

const checkin = (entry: TurnEntry | undefined): boolean => entry?.role === "user" && entry.text.includes(BOT_CHECKIN)

function endsQuiet(entries: readonly TurnEntry[]): boolean {
  const said = entries.filter((entry) => entry.role === "assistant" && entry.text.trim() !== "").at(-1)
  if (said) return saysQuiet(said.text)
  return checkin(entries[0]) && entries.some((entry) => entry.role === "system" && entry.tools.length === 0)
}

export function botTurns<T extends TurnEntry>(entries: readonly T[]): BotTurn<T>[] {
  const turns: { by: BotTurn<T>["by"]; entries: T[] }[] = []
  for (const entry of entries) {
    const byRove = entry.scheduled === true || checkin(entry) || FROM_ROVE.has(entry.notice?.rove ?? "")
    if (byRove || entry.role === "user" || entry.notice) turns.push({ by: byRove ? "rove" : "owner", entries: [entry] })
    else if (turns.length > 0) turns.at(-1)?.entries.push(entry)
    else turns.push({ by: "unseen", entries: [entry] })
  }
  return turns.map((turn) => ({ ...turn, quiet: endsQuiet(turn.entries) }))
}
