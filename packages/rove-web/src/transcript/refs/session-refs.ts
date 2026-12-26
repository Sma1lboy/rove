import type { TaskRow } from "rove-bridge/protocol"
import { botById, isBot } from "../../bots/bots.ts"

export interface SessionRef {
  readonly title: string
  readonly href: string
}

const REF = /\[((?:\\[^\n]|[^\\[\]\n])+)\]\((rove:\/\/(?:session|bot)\/[^\s()]+)\)/g
const HREF = /^rove:\/\/(session|bot)\/(.+)$/
const SPECIAL = /[\\`*_~[\]<>&|]/g
const ESCAPED = /\\([!-/:-@[-`{-~])/g

const written = (title: string): string => title.replace(ESCAPED, "$1")

export const refTitle = (row: TaskRow): string =>
  (row.label || row.title).replace(/[\s\p{Cc}]+/gu, " ").trim() || row.id

export function refHref(row: TaskRow, rows: readonly TaskRow[]): string {
  const bot = isBot(row) ? row.repo.split(/[\\/]/).pop() : undefined
  return bot && botById(rows, bot)?.id === row.id ? `rove://bot/${bot}` : `rove://session/${row.id}`
}

export function refRow(rows: readonly TaskRow[], href: string): TaskRow | undefined {
  const [, kind, id = ""] = HREF.exec(href) ?? []
  return kind === "bot" ? botById(rows, id) : rows.find((row) => row.id === id)
}

export const refLink = ({ title, href }: SessionRef): string => `[${title.replace(SPECIAL, "\\$&")}](${href})`

export const swapRefs = (text: string, swap: (ref: SessionRef) => string): string =>
  text.replace(REF, (_, title: string, href: string) => swap({ title: written(title), href }))

export const refsAsText = (text: string): string => swapRefs(text, (ref) => ref.title)

export function refParts(text: string): (string | SessionRef)[] {
  const parts: (string | SessionRef)[] = []
  let last = 0
  for (const m of text.matchAll(REF)) {
    if (m.index > last) parts.push(text.slice(last, m.index))
    parts.push({ title: written(m[1] ?? ""), href: m[2] ?? "" })
    last = m.index + m[0].length
  }
  if (last < text.length) parts.push(text.slice(last))
  return parts
}
