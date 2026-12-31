import type { ScreenBlock } from "@sma1lboy/rove-core/types/screen-chat.ts"
import { entryOf, letters, partText } from "../screen-chat.ts"
import type { Entry } from "../transcript-data.ts"

export interface Tail {
  readonly from: number | null
  readonly blocks: readonly ScreenBlock[]
}

function inItsWords(block: ScreenBlock, { text }: Entry): ScreenBlock {
  if (block.kind !== "user") return block
  const lines = text.split("\n").filter((line) => line.trim() !== "")
  const same = lines.length === block.parts.length && letters(block.parts.map(partText).join("")) === letters(text)
  return same ? { ...block, parts: lines.map((line) => ({ kind: "para", inline: [{ text: line.trim() }] })) } : block
}

function turnTail(entries: readonly Entry[], [asked, ...rest]: readonly ScreenBlock[]): Tail {
  const said = asked as ScreenBlock
  const same = entryOf(entries, said)
  const answered = entries.some((entry) => same && entry.index > same.index && entry.role === "assistant" && entry.text)
  if (same && (!answered || rest.some((block) => block.kind === "text")))
    return { from: same.index, blocks: [inItsWords(said, same), ...rest] }
  const turn = entries.slice(entries.map((entry) => entry.role).lastIndexOf("user") + 1)
  for (const [i, block] of rest.entries()) {
    const known = block.kind === "text" && !block.partial ? entryOf(turn, block) : undefined
    if (known) return { from: known.index, blocks: rest.slice(i) }
  }
  return { from: null, blocks: [said, ...rest] }
}

export function liveTail(entries: readonly Entry[], blocks: readonly ScreenBlock[], appendOnly = false): Tail {
  const asked = appendOnly ? -1 : blocks.map((block) => block.kind === "user" && !block.queued).lastIndexOf(true)
  if (asked !== -1) return turnTail(entries, blocks.slice(asked))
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

export function withoutSending(tail: Tail, sending: readonly string[]): Tail {
  const [first, ...rest] = tail.blocks
  if (tail.from !== null || first?.kind !== "user") return tail
  const said = letters(first.parts.map(partText).join(""))
  return sending.some((text) => letters(text) === said) ? { from: null, blocks: rest } : tail
}
