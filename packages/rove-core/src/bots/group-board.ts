import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { groupDir, lockedGroup } from "./group-store.ts"
import {
  BOARD_ITEMS,
  BOARD_KINDS,
  type BoardAuthor,
  type BoardItem,
  type BoardKind,
  type GroupBoard,
  type GroupHandoff,
} from "./group.ts"
export { BOARD_KINDS, type BoardAuthor, type BoardItem, type BoardKind, type GroupBoard } from "./group.ts"

export const BOARD_TEXT = 280
export const BOARD_URL = 500
export { BOARD_ITEMS } from "./group.ts"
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
): { added: string[]; done: string[]; same: string[]; left: BoardWrite[] } {
  return lockedGroup(id, () => {
    const board = readBoard(id)
    let { next } = board
    const items = [...board.items]
    const added: string[] = []
    const done: string[] = []
    const same: string[] = []
    const left: BoardWrite[] = []
    const at = Date.now()
    for (const edit of edits) {
      if ("done" in edit) {
        const i = items.findIndex((item) => item.id === edit.done && item.kind === "todo" && !item.done)
        if (i < 0) continue
        items[i] = { ...items[i], done: { by, at } } as BoardItem
        done.push(edit.done)
        continue
      }
      const twin = items.find((x) => !x.done && x.kind === edit.kind && x.text === edit.text && x.url === edit.url)
      if (twin) {
        same.push(twin.id)
        continue
      }
      if (items.length >= BOARD_ITEMS) {
        left.push(edit)
        continue
      }
      const item: BoardItem = { id: `b-${next++}`, ...edit, by, at, ...(from && { from }) }
      items.push(item)
      added.push(item.id)
    }
    if (added.length || done.length) saveBoard(id, { ...board, next, items })
    return { added, done, same, left }
  })
}

type Sent = Pick<GroupHandoff, "from" | "item" | "to">
const place = (to: GroupHandoff["to"]) => (to.kind === "issue" ? to.repo : to.task)

export function sentAlready(id: string, source: Pick<GroupHandoff, "from" | "item">, to: string) {
  return readBoard(id).sent?.find(
    (h) => place(h.to) === to && (source.item ? h.item === source.item : !h.item && h.from === source.from),
  )
}

export function recordHandoff(id: string, sent: Sent): GroupHandoff {
  return lockedGroup(id, () => {
    const board = readBoard(id)
    const handoff = { id: `h-${(board.sent?.length ?? 0) + 1}`, ...sent, at: Date.now() }
    saveBoard(id, { ...board, sent: [...(board.sent ?? []), handoff] })
    return handoff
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

export const BOARD_OFFER = [
  "The group has a shared board that only the owner fills. You cannot write on it and must never say you did, and never say you are unable to: you propose, the owner confirms.",
  "When the owner asks you for tasks, a plan or a decision worth keeping, or agrees that something should go on the board, end your reply with one block of at most five lines:",
  "```board",
  "todo: <a task>",
  "decision: <what was decided>",
  "point: <a key point>",
  "link: <title> | https://<address>",
  "```",
  "The block is removed from your message and shown under it as a proposal the owner can add, in whole or in part. Say in one short sentence that the list is ready to add; do not repeat it as text and do not mention the block.",
].join("\n")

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
