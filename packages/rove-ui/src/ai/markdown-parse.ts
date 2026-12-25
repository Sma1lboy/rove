export type Align = "left" | "center" | "right" | undefined
export type Block =
  | { readonly kind: "heading"; readonly raw: string; readonly depth: number; readonly text: string }
  | { readonly kind: "paragraph"; readonly raw: string; readonly text: string }
  | { readonly kind: "code"; readonly raw: string; readonly language: string; readonly code: string }
  | { readonly kind: "quote"; readonly raw: string; readonly blocks: readonly Block[] }
  | { readonly kind: "rule"; readonly raw: string }
  | {
      readonly kind: "list"
      readonly raw: string
      readonly ordered: boolean
      readonly start: number
      readonly items: readonly { readonly task: boolean | null; readonly blocks: readonly Block[] }[]
    }
  | {
      readonly kind: "table"
      readonly raw: string
      readonly align: readonly Align[]
      readonly head: readonly string[]
      readonly rows: readonly (readonly string[])[]
    }

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([\w+#.-]*)/
const HEADING = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/
const RULE = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])(\s+|$)(.*)$/
const DIVIDER = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/
const HALF = /^\s*(?:[-*+>]|#{1,6}|\d{1,9}[.)]?|`{1,3}|~{1,3}|\|[\s|:-]*)?\s*$/

const cells = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, "")
    .replace(/(?<!\\)\|$/, "")
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replace(/\\\|/g, "|"))

const startsBlock = (line: string, next: string | undefined): boolean =>
  FENCE.test(line) ||
  HEADING.test(line) ||
  RULE.test(line) ||
  /^ {0,3}>/.test(line) ||
  ITEM.test(line) ||
  (line.includes("|") && next !== undefined && DIVIDER.test(next) && next.includes("-"))

export function settle(source: string): string {
  const lines = source.replace(/\r\n?/g, "\n").split("\n")
  let fenced = false
  for (const line of lines.slice(0, -1)) if (FENCE.test(line)) fenced = !fenced
  if (fenced) return lines.join("\n")
  const last = lines.at(-1) ?? ""
  const under = lines.at(-2) ?? ""
  if (HALF.test(last) && !(DIVIDER.test(last) && last.includes("-") && under.includes("|"))) lines.pop()
  const at = lines.length - 1
  const tail = lines[at] ?? ""
  if (tail.trimStart().startsWith("|")) {
    let up = at
    while (up >= 0 && (lines[up] ?? "").includes("|") && !DIVIDER.test(lines[up] ?? "")) up--
    if (up < 0 || !DIVIDER.test(lines[up] ?? "") || up === 0) lines.pop()
  } else if (tail && !FENCE.test(tail)) lines[at] = closeInline(tail)
  return lines.join("\n")
}

export function closeInline(text: string): string {
  let out = text.replace(/!?\[([^\]\n]*)\]\([^)\n]*$/, "$1").replace(/!?\[([^\]\n]*)$/, "$1")
  const ticks = out.match(/(?<!\\)`/g)?.length ?? 0
  if (ticks % 2) return `${out}\``
  out = out.replace(/(?:\*{1,3}|_{1,2}|~{1,2})$/, "")
  const bold = out.match(/\*\*/g)?.length ?? 0
  if (bold % 2) out = `${out}**`
  const strike = out.match(/~~/g)?.length ?? 0
  if (strike % 2) out = `${out}~~`
  const stars = out.replace(/\*\*/g, "").match(/(?<![\\\s])\*|\*(?!\s)/g)?.length ?? 0
  if (stars % 2) out = `${out}*`
  return out
}

export function parse(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n")
  const out: Block[] = []
  let i = 0
  const rawFrom = (start: number) => lines.slice(start, i).join("\n")
  while (i < lines.length) {
    const line = lines[i] ?? ""
    const start = i
    if (!line.trim()) {
      i++
      continue
    }
    const fence = line.match(FENCE)
    if (fence) {
      const mark = fence[1] ?? "```"
      const indent = line.match(/^ */)?.[0].length ?? 0
      const body: string[] = []
      i++
      while (i < lines.length && !new RegExp(`^ {0,3}${mark[0]}{${mark.length},}\\s*$`).test(lines[i] ?? "")) {
        body.push((lines[i] ?? "").replace(new RegExp(`^ {0,${indent}}`), ""))
        i++
      }
      i++
      out.push({ kind: "code", raw: rawFrom(start), language: fence[2] ?? "", code: body.join("\n") })
      continue
    }
    const heading = line.match(HEADING)
    if (heading) {
      i++
      out.push({ kind: "heading", raw: line, depth: heading[1]?.length ?? 1, text: heading[2] ?? "" })
      continue
    }
    if (RULE.test(line)) {
      i++
      out.push({ kind: "rule", raw: line })
      continue
    }
    if (/^ {0,3}>/.test(line)) {
      const body: string[] = []
      while (i < lines.length && (lines[i] ?? "").trim() && (/^ {0,3}>/.test(lines[i] ?? "") || body.length)) {
        if (!/^ {0,3}>/.test(lines[i] ?? "") && startsBlock(lines[i] ?? "", lines[i + 1])) break
        body.push((lines[i] ?? "").replace(/^ {0,3}> ?/, ""))
        i++
      }
      out.push({ kind: "quote", raw: rawFrom(start), blocks: parse(body.join("\n")) })
      continue
    }
    const next = lines[i + 1]
    if (line.includes("|") && next !== undefined && DIVIDER.test(next) && next.includes("-")) {
      const head = cells(line)
      const align = cells(next).map(
        (cell): Align =>
          cell.startsWith(":") && cell.endsWith(":") ? "center" : cell.endsWith(":") ? "right" : undefined,
      )
      i += 2
      const rows: string[][] = []
      while (i < lines.length && (lines[i] ?? "").trim() && (lines[i] ?? "").includes("|")) {
        const row = cells(lines[i] ?? "")
        rows.push(head.map((_, c) => row[c] ?? ""))
        i++
      }
      out.push({ kind: "table", raw: rawFrom(start), align, head, rows })
      continue
    }
    const first = line.match(ITEM)
    if (first) {
      const ordered = /\d/.test(first[2] ?? "")
      const base = first[1]?.length ?? 0
      const items: { task: boolean | null; blocks: Block[] }[] = []
      while (i < lines.length) {
        const item = (lines[i] ?? "").match(ITEM)
        if (!item || (item[1]?.length ?? 0) > base + 1 || /\d/.test(item[2] ?? "") !== ordered) break
        const inset = (item[1]?.length ?? 0) + (item[2]?.length ?? 1) + 1
        let text = item[4] ?? ""
        const task = text.match(/^\[([ xX])\](?:\s+|$)/)
        if (task) text = text.slice(task[0].length)
        const body = [text]
        i++
        while (i < lines.length) {
          const more = lines[i] ?? ""
          const depth = more.match(/^\s*/)?.[0].length ?? 0
          if (!more.trim()) {
            const after = lines[i + 1] ?? ""
            if (!after.trim() || (after.match(/^\s*/)?.[0].length ?? 0) < Math.min(inset, base + 2)) break
            body.push("")
            i++
            continue
          }
          if (depth < Math.min(inset, base + 2)) {
            if (startsBlock(more, lines[i + 1])) break
            body.push(more.trim())
            i++
            continue
          }
          body.push(more.slice(Math.min(inset, depth)))
          i++
        }
        items.push({ task: task ? task[1] !== " " : null, blocks: parse(body.join("\n")) })
        while (i < lines.length && !(lines[i] ?? "").trim() && ITEM.test(lines[i + 1] ?? "")) i++
      }
      out.push({ kind: "list", raw: rawFrom(start), ordered, start: Number.parseInt(first[2] ?? "1", 10) || 1, items })
      continue
    }
    const body: string[] = []
    while (i < lines.length && (lines[i] ?? "").trim() && !(body.length && startsBlock(lines[i] ?? "", lines[i + 1]))) {
      body.push((lines[i] ?? "").trim())
      i++
    }
    out.push({ kind: "paragraph", raw: rawFrom(start), text: body.join("\n") })
  }
  return out
}
