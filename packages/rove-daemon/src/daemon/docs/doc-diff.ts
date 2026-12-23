import { createTwoFilesPatch, diffArrays } from "diff"
import type { DocPart, DocSection } from "../contracts/doc-contracts.ts"

interface Hunk {
  readonly a: number
  readonly aEnd: number
  readonly b: number
  readonly bEnd: number
}

interface Block extends DocPart {
  readonly heading: string | null
}

const GIVE_UP_MS = 1000
const CONTEXT = 3

export function diffHunks(a: readonly string[], b: readonly string[]): Hunk[] {
  const parts = diffArrays([...a], [...b], { timeout: GIVE_UP_MS })
  if (!parts) return [{ a: 0, aEnd: a.length, b: 0, bEnd: b.length }]
  const hunks: Hunk[] = []
  let x = 0
  let y = 0
  let open: Hunk | null = null
  for (const { added, removed, value } of [...parts, { added: false, removed: false, value: [] }]) {
    if (added || removed) {
      open ??= { a: x, aEnd: x, b: y, bEnd: y }
      if (removed) open = { ...open, aEnd: x + value.length }
      else open = { ...open, bEnd: y + value.length }
    } else if (open) {
      hunks.push(open)
      open = null
    }
    if (!added) x += value.length
    if (!removed) y += value.length
  }
  return hunks
}

const linesOf = (text: string): string[] => (text === "" ? [] : text.replace(/\r?\n$/, "").split(/\r?\n/))

export function docBlocks(text: string): Block[] {
  const blocks: Block[] = []
  let heading: string | null = null
  let open: string[] = []
  let start = 0
  let fence: string | null = null
  const close = () => {
    if (open.length > 0) blocks.push({ line: start + 1, count: open.length, text: open.join("\n"), heading })
    open = []
  }
  for (const [i, line] of linesOf(text).entries()) {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (fence === null) {
      const title = /^ {0,3}#{1,6}[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/.exec(line)?.[1]
      if (title || line.trim() === "") close()
      if (title) {
        heading = title
        blocks.push({ line: i + 1, count: 1, text: line, heading })
      }
      if (title || line.trim() === "") continue
      if (mark) fence = mark
    } else if (mark?.startsWith(fence) && line.trim() === mark) fence = null
    if (open.length === 0) start = i
    open.push(line)
  }
  close()
  return blocks
}

function partOf(blocks: readonly Block[], from: number, to: number): DocPart | null {
  const first = blocks[from]
  const last = blocks[to - 1]
  if (!first || !last || from >= to) return null
  const text = blocks
    .slice(from, to)
    .map((block) => block.text)
    .join("\n\n")
  return { line: first.line, count: last.line + last.count - first.line, text }
}

export function docSections(before: string, after: string): DocSection[] {
  const a = docBlocks(before)
  const b = docBlocks(after)
  const key = (block: Block) => block.text.trimEnd()
  return diffHunks(a.map(key), b.map(key)).map((hunk) => {
    const was = partOf(a, hunk.a, hunk.aEnd)
    const now = partOf(b, hunk.b, hunk.bEnd)
    return {
      kind: was === null ? "added" : now === null ? "removed" : "changed",
      heading: (now ? b[hunk.b] : a[hunk.a])?.heading ?? null,
      before: was,
      after: now,
    }
  })
}

export function docPatch(name: string, before: string, after: string): string | null {
  const patch = createTwoFilesPatch(name, name, before, after, "", "", { context: CONTEXT, timeout: GIVE_UP_MS })
  return patch === undefined ? null : patch
}
