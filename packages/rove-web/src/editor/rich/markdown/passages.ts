import type { Node as PmNode, Schema } from "@tiptap/pm/model"
import type { Passage } from "../../passage.ts"
import { MarkdownDocument } from "./document.ts"
import { type Part, type Range, type TextLines, firstRow, rowsBefore, textLines } from "./lines.ts"

interface Spot extends Range {
  readonly char: string
}

function spotsIn(node: PmNode, start: number): Spot[] {
  const out: Spot[] = []
  node.forEach((child, offset) => {
    const at = start + 1 + offset
    if (!child.isText && !child.isLeaf) {
      out.push(...spotsIn(child, at))
      return
    }
    const words = child.text ?? String(child.attrs.source ?? "")
    for (let i = 0; i < words.length; i++) {
      const char = words[i] as string
      if (/\s/.test(char)) continue
      out.push(child.isText ? { char, from: at + i, to: at + i + 1 } : { char, from: at, to: at + child.nodeSize })
    }
  })
  return out
}

function spotsOn({ node, pos, from, to }: TextLines, wanted: Range): Spot[] {
  const spots = spotsIn(node, pos)
  const first = firstRow(node, { from, to })
  if (first === null || (from >= wanted.from && to <= wanted.to)) return spots
  return spots.filter((spot) => {
    const row = first + rowsBefore(node, spot.from - pos - 1)
    return row >= wanted.from && row <= wanted.to
  })
}

const joined = (spots: readonly Spot[]): string => spots.map(({ char }) => char).join("")

function shownWords(schema: Schema, text: string): string {
  const opened = new MarkdownDocument(schema).open(text.replace(/\r\n?/g, "\n"))
  return "nodes" in opened ? joined(opened.nodes.flatMap((node) => spotsIn(node, 0))) : ""
}

export function passageRanges(blocks: readonly Part[], schema: Schema, passages: readonly Passage[]): (Range | null)[] {
  return passages.map(({ from, to, text }) => {
    const spots = blocks.flatMap((block) => textLines(block, { from, to })).flatMap((one) => spotsOn(one, { from, to }))
    const words = joined(spots)
    const places = [() => text.replace(/\s+/g, ""), () => shownWords(schema, text)]
    for (const want of places.map((one) => one()).filter(Boolean)) {
      const at = words.indexOf(want)
      if (at >= 0) return { from: (spots[at] as Spot).from, to: (spots[at + want.length - 1] as Spot).to }
    }
    const [first, last] = [spots[0], spots.at(-1)]
    return first && last ? { from: first.from, to: last.to } : null
  })
}
