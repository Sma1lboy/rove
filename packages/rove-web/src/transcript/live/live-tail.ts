import type { ScreenBlock } from "@sma1lboy/rove-core/types/screen-chat.ts"
import { entryOf, letters, partText } from "../screen-chat.ts"
import type { Entry } from "../transcript-data.ts"

export interface Tail {
  readonly from: number | null
  readonly blocks: readonly ScreenBlock[]
  readonly underSent?: true
  readonly askedSaved?: true
}

const going = (block: ScreenBlock): boolean =>
  block.kind === "tool" ? block.state === "running" : block.kind === "text" && block.partial === true

function turnTail(entries: readonly Entry[], [asked, ...rest]: readonly ScreenBlock[], done: number): Tail {
  const said = asked as ScreenBlock
  const same = entryOf(entries, said)
  const isNew: Tail = { from: null, blocks: [said, ...rest] }
  if (same) {
    const over = same.index <= done
    const replies = entries.filter(({ index, role, text }) => index > same.index && role === "assistant" && text !== "")
    const known = rest.map((block) => block.kind === "text" && entryOf(replies, block) !== undefined).lastIndexOf(true)
    if (!over) return { from: same.index + 1, blocks: [said, ...rest], askedSaved: true }
    if (replies.length > 0 && known === -1 && !rest.some((block) => block.kind === "text")) return isNew
    const more = rest.slice(known + 1)
    const from = more.findIndex(going)
    return { from: null, blocks: from === -1 ? [] : more.slice(from) }
  }
  const turn = entries.slice(entries.map((entry) => entry.role).lastIndexOf("user") + 1)
  for (const [i, block] of rest.entries()) {
    const known = block.kind === "text" && !block.partial ? entryOf(turn, block) : undefined
    if (known) return { from: known.index, blocks: rest.slice(i) }
  }
  return isNew
}

export function liveTail(
  entries: readonly Entry[],
  blocks: readonly ScreenBlock[],
  appendOnly = false,
  done = -1,
): Tail {
  const asked = appendOnly ? -1 : blocks.map((block) => block.kind === "user" && !block.queued).lastIndexOf(true)
  if (asked !== -1) return turnTail(entries, blocks.slice(asked), done)
  const whole = (block: ScreenBlock) => block.kind === "user" || (block.kind === "text" && !block.partial)
  const saved = appendOnly ? entries.slice(entries.map((entry) => entry.role).lastIndexOf("user") + 1) : entries
  for (const [i, block] of blocks.entries()) {
    const same = whole(block) ? entryOf(saved, block) : undefined
    if (appendOnly && same) return { from: null, blocks: [] }
    if (same) return { from: same.index, blocks: blocks.slice(i) }
  }
  const start = blocks.findIndex(whole)
  if (start !== -1) return { from: null, blocks: blocks.slice(start) }
  const last = blocks.at(-1)
  return { from: null, blocks: last?.kind === "tool" && last.state === "running" ? [last] : [] }
}

const words = (block: ScreenBlock): string | null =>
  block.kind === "user" ? letters(block.parts.map(partText).join("")) : null

export function withoutWaiting(tail: Tail, waiting: readonly string[]): Tail {
  if (waiting.length === 0) return tail
  const rows = new Set(waiting.map(letters))
  const shownBelow = (block: ScreenBlock, i: number) =>
    block.kind === "user" && (i > 0 || block.queued === true || tail.from === null) && rows.has(words(block) ?? "")
  return tail.blocks.some(shownBelow) ? { ...tail, blocks: tail.blocks.filter((b, i) => !shownBelow(b, i)) } : tail
}

export function withoutSending(tail: Tail, sending: readonly string[]): Tail {
  const [first, ...rest] = tail.blocks
  if (tail.from !== null || first?.kind !== "user") return tail
  const said = words(first)
  return sending.some((text) => letters(text) === said) ? { from: null, blocks: rest, underSent: true } : tail
}
