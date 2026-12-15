import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { groupDir, lockedGroup } from "./group-store.ts"
import type { GroupMember } from "./group.ts"

export const BOARD_KINDS = ["point", "todo", "decision", "link"] as const
export type BoardKind = (typeof BOARD_KINDS)[number]
export type BoardAuthor = { readonly kind: "owner" } | { readonly kind: "bot"; readonly member: GroupMember }

export interface BoardItem {
  readonly id: string
  readonly kind: BoardKind
  readonly text: string
  readonly url?: string
  readonly by: BoardAuthor
  readonly at: number
  readonly from?: string
  readonly done?: { readonly by: BoardAuthor; readonly at: number }
}

export interface GroupBoard {
  readonly next: number
  readonly items: readonly BoardItem[]
}

export const BOARD_TEXT = 280
export const BOARD_URL = 500
export const BOARD_ITEMS = 100
export const BOARD_LINES = 5

export interface BoardWrite {
  readonly kind: BoardKind
  readonly text: string
  readonly url?: string
}

export type BoardEdit = BoardWrite | { readonly done: string }

const boardFile = (id: string) => join(groupDir(id), "board.json")

export const readBoard = (id: string): GroupBoard =>
  existsSync(boardFile(id)) ? JSON.parse(readFileSync(boardFile(id), "utf8")) : { next: 1, items: [] }

function saveBoard(id: string, board: GroupBoard): void {
  const tmp = `${boardFile(id)}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(board), { mode: 0o600 })
  renameSync(tmp, boardFile(id))
}

export function safeUrl(raw: string): string | null {
  if (raw.length > BOARD_URL) return null
  try {
    const url = new URL(raw)
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null
  } catch {
    return null
  }
}

export function boardWrite(kind: unknown, text: unknown, url?: unknown): BoardWrite | null {
  if (typeof kind !== "string" || !(BOARD_KINDS as readonly string[]).includes(kind)) return null
  if (typeof text !== "string") return null
  const clean = text.replace(/\s+/g, " ").trim()
  if (!clean || clean.length > BOARD_TEXT) return null
  if (kind !== "link") return url === undefined || url === "" ? { kind: kind as BoardKind, text: clean } : null
  const href = typeof url === "string" ? safeUrl(url.trim()) : null
  return href ? { kind: "link", text: clean, url: href } : null
}

export function applyBoard(
  id: string,
  edits: readonly BoardEdit[],
  by: BoardAuthor,
  from?: string,
): { added: string[]; done: string[] } {
  return lockedGroup(id, () => {
    const board = readBoard(id)
    let { next } = board
    const items = [...board.items]
    const added: string[] = []
    const done: string[] = []
    const at = Date.now()
    for (const edit of edits) {
      if ("done" in edit) {
        const i = items.findIndex((item) => item.id === edit.done && item.kind === "todo" && !item.done)
        if (i < 0) continue
        items[i] = { ...items[i], done: { by, at } } as BoardItem
        done.push(edit.done)
        continue
      }
      if (items.length >= BOARD_ITEMS) break
      const item: BoardItem = { id: `b-${next++}`, ...edit, by, at, ...(from && { from }) }
      items.push(item)
      added.push(item.id)
    }
    if (added.length || done.length) saveBoard(id, { next, items })
    return { added, done }
  })
}

export function setBoardDone(id: string, item: string, done: boolean): void {
  lockedGroup(id, () => {
    const board = readBoard(id)
    const i = board.items.findIndex((x) => x.id === item && x.kind === "todo")
    if (i < 0) throw new Error("Board item not found")
    const items = [...board.items]
    const { done: _, ...rest } = items[i] as BoardItem
    items[i] = done ? { ...rest, done: { by: { kind: "owner" }, at: Date.now() } } : rest
    saveBoard(id, { ...board, items })
  })
}

export function removeBoardItem(id: string, item: string): void {
  lockedGroup(id, () => {
    const board = readBoard(id)
    if (!board.items.some((x) => x.id === item)) throw new Error("Board item not found")
    saveBoard(id, { ...board, items: board.items.filter((x) => x.id !== item) })
  })
}

const BLOCK = /\n?```board[ \t]*\n([\s\S]*?)\n```[ \t]*$/

export function takeBoardBlock(reply: string): { text: string; edits: BoardEdit[] } {
  const match = BLOCK.exec(reply.trimEnd())
  if (!match) return { text: reply, edits: [] }
  const edits: BoardEdit[] = []
  for (const line of (match[1] ?? "").split("\n").slice(0, BOARD_LINES)) {
    const [, kind = "", body = ""] = /^\s*([a-z]+)\s*:\s*(.*)$/.exec(line) ?? []
    if (kind === "done") {
      if (/^b-\d{1,6}$/.test(body.trim())) edits.push({ done: body.trim() })
      continue
    }
    const [text, url] = kind === "link" ? body.split(/\s+\|\s+/) : [body]
    const write = boardWrite(kind, text, url)
    if (write) edits.push(write)
  }
  return { text: reply.trimEnd().slice(0, match.index).trimEnd(), edits }
}

const author = (by: BoardAuthor) => (by.kind === "owner" ? "owner" : `@${by.member.handle}`)

export function boardContext(id: string, limit = 1500): string {
  const lines: string[] = []
  let size = 0
  for (const item of [...readBoard(id).items].reverse().slice(0, 20)) {
    const mark = item.kind === "todo" ? (item.done ? "[x] " : "[ ] ") : ""
    const line = `${item.id} ${item.kind} ${mark}${item.text}${item.url ? ` <${item.url}>` : ""} (by ${author(item.by)})`
    if (size + line.length > limit) break
    lines.unshift(line)
    size += line.length + 1
  }
  return lines.join("\n")
}

export const BOARD_HOWTO = [
  "The group has a shared board. Only when something is worth keeping, end your reply with one block of at most five lines:",
  "```board",
  "todo: <a task>",
  "decision: <what was decided>",
  "point: <a key point>",
  "link: <title> | https://<address>",
  "done: b-<id of an open todo>",
  "```",
  "The block is removed from your message; do not mention it.",
].join("\n")
