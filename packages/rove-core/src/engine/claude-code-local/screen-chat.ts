/**
 * Claude Code's screen as conversation blocks. Its layout: `❯` on a tinted band is what the user sent, `⏺` starts
 * a reply or a tool call (the dot's colour says running, done or failed), `⎿` hangs a call's result under it, a
 * grey unmarked line summarises folded calls, and the prompt sits between two rules above the footer. Pure.
 */

import type {
  ScreenBlock,
  ScreenChat,
  ScreenDiffLine,
  ScreenInline,
  ScreenPart,
  ScreenRow,
} from "@sma1lboy/rove-core/types/screen-chat.ts"

const RULE = /^─{10,}/
const LOGO = /^\s*[▐▛▜▝▘▗▖█▀▄]/
const STATUS = /^[✻✢✳✶✽✺✹·*∗] \S/
const TOOL = /^⏺ ([A-Za-z][\w.:\- ]*?)\((.*)$/
const ITEM = /^(\s*)([-•]|\d+[.)]) /
const DIFF = /^\s*(\d+) ([+-])(.*)$/
/** A key hint the engine hangs on a line: "(ctrl+o to expand)". */
const HINT = /\s*\((?:ctrl|shift|alt|esc)\b[^)]*\)\s*$/i
const CJK = /[⺀-鿿　-〿＀-￯]/
/** Columns before a block's words: the marker and its space, or the indent of a continued row. */
const LEAD = 2

const textOf = (row: ScreenRow): string => row.map((run) => run.text).join("")

function rgb(color: string | undefined): readonly [number, number, number] | null {
  if (!color?.startsWith("#")) return null
  const n = Number.parseInt(color.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** A colour with a hue, as against the theme's blacks, whites and greys. */
function hued(color: string | undefined): boolean {
  if (!color) return false
  const v = rgb(color)
  if (!v) return !["p0", "p7", "p8", "p15"].includes(color)
  return Math.max(...v) - Math.min(...v) >= 24
}

// ponytail: "grey" is a brightness band, right for Claude's dark and light themes; read the theme's own subtle colour if a theme breaks it.
function grey(run: { fg?: string; dim?: true }): boolean {
  if (run.dim) return true
  const v = rgb(run.fg)
  if (!v || hued(run.fg)) return false
  const light = (v[0] + v[1] + v[2]) / 3
  return light > 70 && light < 200
}

const inked = (row: ScreenRow) => row.filter((run) => run.text.trim() !== "")
const allGrey = (row: ScreenRow): boolean => inked(row).length > 0 && inked(row).every(grey)
/** A folded-calls line starts in the grey ink; a count in it may carry its own colour ("1 failed"). */
const greyLed = (row: ScreenRow): boolean => {
  const first = inked(row)[0]
  return first?.fg !== undefined && grey(first)
}
/** A pill the engine floats over a row ("Jump to bottom"): a grey-backed run on a row that is not the user's band. */
const unpilled = (row: ScreenRow): ScreenRow =>
  row[0]?.bg === undefined ? row.filter((run) => run.bg === undefined || hued(run.bg)) : row
/** A file line the engine numbers in dim ink: its number, and the line after it. */
function numbered(row: ScreenRow): { no: string; text: string } | null {
  const lead = row.findIndex((run) => run.text.trim() !== "")
  const first = row[lead]
  if (!first?.dim || !/^\s*\d+\s*$/.test(first.text)) return null
  return { no: first.text.trim(), text: textOf(row.slice(lead + 1)).trimEnd() }
}
/** A summary line between blocks: grey, unmarked, at the reply's own indent, after a blank row. */
const NOTE_INDENT = /^ {2}\S/
const banded = (row: ScreenRow): boolean => row[0]?.bg !== undefined
const diffTint = (row: ScreenRow): "add" | "del" | null => {
  const v = rgb(row.find((run) => hued(run.bg))?.bg)
  return v ? (v[1] > v[0] ? "add" : "del") : null
}

function append(into: ScreenInline[], piece: ScreenInline): void {
  const last = into.at(-1)
  if (last && last.bold === piece.bold && last.code === piece.code)
    into[into.length - 1] = { ...last, text: last.text + piece.text }
  else if (piece.text !== "") into.push(piece)
}

/** The styled words of a row between two character offsets, trimmed. */
function inlineOf(row: ScreenRow, from: number, to = Number.POSITIVE_INFINITY): ScreenInline[] {
  const out: ScreenInline[] = []
  let at = 0
  for (const run of row) {
    const text = run.text.slice(Math.max(0, from - at), Math.max(0, to - at))
    at += run.text.length
    if (text === "") continue
    if (grey(run) && /^\s*·\s/.test(text)) continue
    append(out, { text, ...(run.bold ? { bold: true } : {}), ...(hued(run.fg) && !run.bold ? { code: true } : {}) })
  }
  while (out[0]?.text.trim() === "") out.shift()
  while (out.at(-1)?.text.trim() === "") out.pop()
  const first = out[0]
  if (first) out[0] = { ...first, text: first.text.trimStart() }
  const last = out.at(-1)
  if (last) out[out.length - 1] = { ...last, text: last.text.trimEnd() }
  return out
}

/** A wrapped row joined to the words before it: a space between, none inside CJK text. */
function join(into: ScreenInline[], more: readonly ScreenInline[]): void {
  const before = into.at(-1)?.text.at(-1) ?? ""
  const after = more[0]?.text[0] ?? ""
  const last = into.at(-1)
  const same = last && more[0] && last.bold === more[0].bold && last.code === more[0].code
  if (before && after && !(CJK.test(before) && CJK.test(after)))
    append(into, same ? { ...last, text: " " } : { text: " " })
  for (const piece of more) append(into, piece)
}

function tableOf(rows: readonly ScreenRow[]): ScreenPart {
  const out: ScreenInline[][][] = []
  let open: ScreenInline[][] | null = null
  for (const row of rows) {
    const text = textOf(row)
    if (!text.trimStart().startsWith("│")) {
      open = null
      continue
    }
    const bars = [...text].flatMap((ch, i) => (ch === "│" ? [i] : []))
    const cells = bars.slice(0, -1).map((bar, i) => inlineOf(row, bar + 1, bars[i + 1]))
    if (!open) {
      open = cells
      out.push(open)
    } else
      for (const [i, cell] of cells.entries()) {
        const into = open[i] ?? []
        open[i] = into
        join(into, cell)
      }
  }
  return { kind: "table", rows: out }
}

/** A reply's rows as paragraphs, list items, code and tables. */
function partsOf(rows: readonly ScreenRow[]): ScreenPart[] {
  const parts: ScreenPart[] = []
  let open: ScreenInline[] | null = null
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i] as ScreenRow
    const text = textOf(row).slice(LEAD).trimEnd()
    const last = parts.at(-1)
    if (text === "") {
      open = null
      // A blank line inside code stays in it when more code follows.
      if (last?.kind === "code" && rows.slice(i + 1).some((r) => textOf(r).trim() !== ""))
        parts.push({ kind: "code", lines: [] })
      continue
    }
    if (text.trimStart().startsWith("┌")) {
      const end = rows.findIndex((r, j) => j > i && textOf(r).trimStart().startsWith("└"))
      const stop = end === -1 ? rows.length - 1 : end
      parts.push(tableOf(rows.slice(i, stop + 1)))
      open = null
      i = stop
      continue
    }
    // ponytail: code is a row with a syntax-palette colour, plus the rows right under one; unhighlighted code reads as a paragraph.
    const code = row.some((run) => /^p\d+$/.test(run.fg ?? "")) || (last?.kind === "code" && !open)
    if (code) {
      if (last?.kind === "code") parts[parts.length - 1] = { kind: "code", lines: [...last.lines, text] }
      else parts.push({ kind: "code", lines: [text] })
      open = null
      continue
    }
    if (text.startsWith("▎")) {
      const said = inlineOf(row, LEAD + 1)
      if (last?.kind === "quote" && open) join(open, said)
      else {
        open = said
        parts.push({ kind: "quote", inline: open })
      }
      continue
    }
    const item = text.match(ITEM)
    if (item) {
      open = inlineOf(row, LEAD + item[0].length)
      parts.push({
        kind: "item",
        marker: item[2] as string,
        depth: Math.floor((item[1] as string).length / 2),
        inline: open,
      })
    } else if (open) join(open, inlineOf(row, LEAD))
    else {
      open = inlineOf(row, LEAD)
      parts.push({ kind: "para", inline: open })
    }
  }
  return parts.filter((part) => part.kind !== "code" || part.lines.length > 0)
}

type Tool = Extract<ScreenBlock, { kind: "tool" }>
type Draft =
  | { kind: "user" | "text"; rows: ScreenRow[]; partial?: true }
  | {
      kind: "tool"
      tool: { -readonly [K in keyof Tool]: Tool[K] }
      result: string[]
      diff: ScreenDiffLine[]
      hung: boolean
    }
  | { kind: "note"; text: string }

const newTool = (name: string, arg: string, state: Tool["state"]): Draft => ({
  kind: "tool",
  tool: { kind: "tool", name, arg, state, result: [], diff: [] },
  result: [],
  diff: [],
  hung: false,
})

/** How many of the engine's own rows are looked through above the prompt for its status line. */
const OWN_ROWS = 4

/**
 * Where the conversation ends. Between it and the prompt's two rules the engine draws rows of its own: its
 * status line at the left edge, a tip hung under that, and notices set against the right edge.
 */
function frame(rows: readonly ScreenRow[]): { end: number; status: ScreenChat["status"] } {
  const rules = rows.flatMap((row, i) => (RULE.test(textOf(row)) ? [i] : []))
  if (rules.length < 2) return { end: rows.length, status: null }
  const rule = rules.at(-2) as number
  const width = textOf(rows[rule] as ScreenRow).trimEnd().length
  const line = (i: number): string => textOf(rows[i] as ScreenRow).trimEnd()
  let end = rule
  let seen = 0
  for (let i = rule - 1; i >= 0 && seen < OWN_ROWS; i--) {
    const text = line(i)
    if (text.trim() === "") continue
    seen++
    if (STATUS.test(text)) return { end: i, status: { text: text.slice(2).trim(), working: text.includes("…") } }
    // ponytail: a row of the conversation that is indented and runs to the last column reads as a notice; none has been seen.
    const notice = /^\s{4,}/.test(text) && text.length >= width - 2
    if (!notice && !/^\s*⎿/.test(text)) break
    if (notice) end = i
  }
  return { end, status: null }
}

export function parseClaudeScreen(rows: readonly ScreenRow[]): ScreenChat {
  const { end, status } = frame(rows)
  const drafts: Draft[] = []
  let blankBefore = true
  for (const raw of rows.slice(0, end)) {
    const row = unpilled(raw)
    const text = textOf(row).trimEnd()
    const cur = drafts.at(-1)
    if (text === "") {
      if (cur?.kind === "user" || cur?.kind === "text") cur.rows.push(row)
      blankBefore = true
      continue
    }
    const wasBlank = blankBefore
    blankBefore = false
    if (LOGO.test(text)) continue
    if (text.startsWith("❯ ") && banded(row)) {
      drafts.push({ kind: "user", rows: [row] })
      continue
    }
    if (/^[⏺ ] \S/.test(text) && row[0]?.text.length === 1 && row[0].fg && grey(row[0])) {
      drafts.push(newTool("", text.slice(LEAD), "running"))
      continue
    }
    if (text.startsWith("⏺ ")) {
      const dot = rgb(row[0]?.fg)
      const call = text.match(TOOL)
      const named = call && row.some((run) => run.bold && run.text.trim() === call[1])
      const state = dot && hued(row[0]?.fg) ? (dot[1] > dot[0] ? "ok" : "failed") : "running"
      if (call && named) drafts.push(newTool(call[1] as string, (call[2] as string).replace(/\)$/, ""), state))
      else drafts.push({ kind: "text", rows: [row] })
      continue
    }
    const hang = text.match(/^\s*⎿\s*(.*)$/)
    if (hang) {
      let tool = cur?.kind === "tool" ? cur : null
      if (!tool) {
        // A grey line with a result under it is a call shown by what it is doing.
        const made = newTool("", cur?.kind === "note" ? cur.text : "", "running")
        if (cur?.kind === "note") drafts.pop()
        drafts.push(made)
        tool = made as Extract<Draft, { kind: "tool" }>
      }
      tool.hung = true
      const said = (hang[1] as string).replace(HINT, "")
      if (said) tool.result.push(said)
      continue
    }
    if (!text.startsWith(" ".repeat(LEAD))) continue
    if (cur?.kind === "tool") {
      const tint = diffTint(row)
      const line = text.match(DIFF)
      const wrapped = tint && text.match(/^\s+[+-](.*)$/)
      const above = cur.diff.at(-1)
      const context = numbered(row)
      if (wrapped && above)
        cur.diff[cur.diff.length - 1] = { ...above, text: above.text + (wrapped[1] as string).trimEnd() }
      else if (line && tint) cur.diff.push({ kind: tint, no: line[1] as string, text: (line[3] ?? "").trimEnd() })
      else if (context) cur.diff.push({ kind: "ctx", ...context })
      else if (!(wasBlank && greyLed(row) && NOTE_INDENT.test(text))) {
        const said = text.trim().replace(HINT, "")
        if (cur.hung && said) cur.result.push(said)
        else if (cur.hung) continue
        else cur.tool.arg = `${cur.tool.arg}${text.trim()}`.replace(/\)$/, "")
      } else drafts.push({ kind: "note", text: text.trim() })
      continue
    }
    if (cur?.kind === "note" && !wasBlank && allGrey(row)) cur.text = `${cur.text} ${text.trim()}`
    else if (wasBlank && greyLed(row) && !banded(row) && NOTE_INDENT.test(text))
      drafts.push({ kind: "note", text: text.trim() })
    else if (cur?.kind === "user" && banded(row)) cur.rows.push(row)
    else if (cur?.kind === "text") cur.rows.push(row)
    else drafts.push({ kind: "text", rows: [row], partial: true })
  }
  const blocks = drafts.flatMap((draft): ScreenBlock[] => {
    if (draft.kind === "note") return [draft]
    if (draft.kind === "tool") {
      // A result with no call above it started off screen.
      if (draft.tool.name === "" && draft.tool.arg === "") return []
      // In a diff, a context line sits one column in, under the signs.
      const signed = draft.diff.some((line) => line.kind !== "ctx")
      const diff = signed
        ? draft.diff.map((line) => (line.kind === "ctx" ? { ...line, text: line.text.replace(/^ /, "") } : line))
        : draft.diff
      return [{ ...draft.tool, result: draft.result, diff }]
    }
    const parts = partsOf(draft.rows)
    if (parts.length === 0) return []
    return [{ kind: draft.kind, parts, ...(draft.partial ? { partial: true as const } : {}) }]
  })
  return { blocks, status }
}
