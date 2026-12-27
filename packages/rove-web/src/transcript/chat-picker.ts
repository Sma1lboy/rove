import { fuzzyMatch } from "@sma1lboy/rove-core/lib/pure/display/fuzzy.ts"
import type { ReactNode } from "react"
import type { SessionRef } from "./refs/session-refs.ts"

export interface PickerTrigger {
  readonly kind: "slash" | "at"
  readonly query: string
  readonly from: number
}

export interface PickerCommand {
  readonly name: string
  readonly source: "builtin" | "project" | "user"
  readonly description?: string
}

export interface PickerItem {
  readonly key: string
  readonly lead?: ReactNode
  readonly trail?: ReactNode
  readonly dim?: boolean
  readonly group: "command" | "file" | "session" | "bot" | "chat"
  readonly ref?: SessionRef
  readonly name: string
  readonly note?: string
  readonly builtin?: true
  readonly insert: string
}

const FILES_SHOWN = 8
const SESSIONS_SHOWN = 4
const COMMANDS_SHOWN = 12

const AT_WORD = /(?:^|\s)@([^\s@]*)$/
const AT_MID_TEXT =
  /(?:^|[\s\u2063\u3000-\u303f\uff00-\uffef\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}])@([^\s@]*)$/u

export function pickerTrigger(text: string, caret: number, midText = false): PickerTrigger | null {
  if (caret < 0) return null
  const before = text.slice(0, Math.min(caret, text.length))
  const slash = /^\/([^\s]*)$/.exec(before)
  if (slash) return { kind: "slash", query: slash[1] ?? "", from: 0 }
  const at = (midText ? AT_MID_TEXT : AT_WORD).exec(before)
  if (at) return { kind: "at", query: at[1] ?? "", from: before.length - (at[1] ?? "").length - 1 }
  return null
}

export function matchRank(query: string, path: string): number {
  const q = query.toLowerCase()
  const whole = path.toLowerCase()
  const base = whole.slice(whole.lastIndexOf("/") + 1)
  if (base.startsWith(q)) return 0
  if (base.includes(q)) return 1
  if (whole.includes(q)) return 2
  return fuzzyMatch(query, path) ? 3 : -1
}

function commandRank(q: string, command: PickerCommand): number {
  const name = command.name.toLowerCase()
  if (name.startsWith(q)) return 0
  if (name.includes(q)) return 1
  const words = command.description?.toLowerCase().split(/[^\p{L}\p{N}]+/u) ?? []
  return words.some((word) => word.startsWith(q)) ? 2 : -1
}

export function pickerItems(
  trigger: PickerTrigger,
  data: {
    readonly commands: readonly PickerCommand[]
    readonly files: readonly string[]
    readonly sessions: readonly { readonly id: string; readonly label: string }[]
  },
): PickerItem[] {
  const q = trigger.query.toLowerCase()
  if (trigger.kind === "slash") {
    return data.commands
      .flatMap((command) => {
        const score = commandRank(q, command)
        return score < 0 ? [] : [{ command, score }]
      })
      .sort((a, b) => a.score - b.score)
      .slice(0, COMMANDS_SHOWN)
      .map(({ command }) => ({
        key: `command:${command.name}`,
        group: "command",
        name: `/${command.name}`,
        ...(command.description ? { note: command.description } : {}),
        ...(command.source === "builtin" ? { builtin: true as const } : {}),
        insert: `/${command.name} `,
      }))
  }
  const files = data.files
    .flatMap((path) => {
      const score = q === "" ? 0 : matchRank(trigger.query, path)
      return score < 0 ? [] : [{ path, score }]
    })
    .sort((a, b) => a.score - b.score || a.path.length - b.path.length || a.path.localeCompare(b.path))
    .slice(0, FILES_SHOWN)
    .map(({ path }): PickerItem => {
      const cut = path.lastIndexOf("/")
      return {
        key: `file:${path}`,
        group: "file",
        name: path.slice(cut + 1),
        ...(cut > 0 ? { note: path.slice(0, cut) } : {}),
        insert: `@${path} `,
      }
    })
  const sessions = data.sessions
    .filter(
      (session) => q === "" || session.label.toLowerCase().includes(q) || fuzzyMatch(trigger.query, session.label),
    )
    .slice(0, SESSIONS_SHOWN)
    .map(
      (session): PickerItem => ({
        key: `session:${session.id}`,
        group: "session",
        name: session.label,
        insert: `session "${session.label.replace(/"/g, "'")}" (${session.id}) `,
      }),
    )
  return [...files, ...sessions]
}

export function applyPick(
  text: string,
  caret: number,
  trigger: PickerTrigger,
  insert: string,
): { text: string; caret: number } {
  const end = Math.min(Math.max(caret, trigger.from), text.length)
  const rest = text.slice(end)
  const glued = insert.endsWith(" ") && rest.startsWith(" ") ? insert.slice(0, -1) : insert
  return { text: text.slice(0, trigger.from) + glued + rest, caret: trigger.from + glued.length }
}

export function replyQuote(text: string): string | null {
  const lines = text.split("\n").map((line) => line.trimEnd())
  while (lines[0] === "") lines.shift()
  while (lines.at(-1) === "") lines.pop()
  if (lines.length === 0) return null
  return `${lines.map((line) => (line === "" ? ">" : `> ${line}`)).join("\n")}\n\n`
}
