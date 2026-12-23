import { replyQuote } from "../transcript/chat-picker.ts"

export interface Passage {
  readonly from: number
  readonly to: number
  readonly text: string
}

export function passageQuote(path: string, { from, to, text }: Passage): string | null {
  const quoted = replyQuote(text.replace(/\r\n/g, "\n").replace(/\n{3,}/g, "\n\n"))
  return quoted && `${path}:${from === to ? from : `${from}-${to}`}\n${quoted}`
}

const linesOf = (node: Node): readonly number[] =>
  (node.parentElement?.closest<HTMLElement>("[data-lines]")?.dataset.lines ?? "").split("-").filter(Boolean).map(Number)

export function renderedPassage(range: Range, text: string): Passage | null {
  const root = range.commonAncestorContainer
  const inside: Node[] = root.nodeType === Node.TEXT_NODE ? [root] : []
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    if (!range.intersectsNode(node)) continue
    const start = node === range.startContainer ? range.startOffset : 0
    const end = node === range.endContainer ? range.endOffset : undefined
    if ((node as Text).data.slice(start, end).trim()) inside.push(node)
  }
  const lines = inside.flatMap(linesOf)
  return lines.length === 0 ? null : { from: Math.min(...lines), to: Math.max(...lines), text }
}
