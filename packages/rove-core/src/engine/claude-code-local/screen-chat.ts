import type {
  ScreenBlock,
  ScreenChat,
  ScreenDiffLine,
  ScreenInline,
  ScreenMenu,
  ScreenMenuOption,
  ScreenMenuTab,
  ScreenMode,
  ScreenPart,
  ScreenRow,
} from "@sma1lboy/rove-core/types/screen-chat.ts"

const RULE = /^─{10,}/
const LOGO = /^\s*[▐▛▜▝▘▗▖█▀▄]/
const STATUS = /^[✻✢✳✶✽✺✹·*∗] \S/
const TOOL = /^[⏺●] ([A-Za-z][\w.:\- ]*?)\((.*)$/
const ITEM = /^(\s*)([-•]|\d+[.)]) /
const DIFF = /^\s*(\d+) ([+-])(.*)$/
const HINT = /\s*\((?:ctrl|shift|alt|esc)\b[^)]*\)\s*$/i
const CJK = /[⺀-鿿　-〿＀-￯]/
const LEAD = 2

const textOf = (row: ScreenRow): string => row.map((run) => run.text).join("")

function rgb(color: string | undefined): readonly [number, number, number] | null {
  if (!color?.startsWith("#")) return null
  const n = Number.parseInt(color.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

function hued(color: string | undefined): boolean {
  if (!color) return false
  const v = rgb(color)
  if (!v) return !["p0", "p7", "p8", "p15"].includes(color)
  return Math.max(...v) - Math.min(...v) >= 24
}

function grey(run: { fg?: string; dim?: true }): boolean {
  if (run.dim || run.fg === "p7" || run.fg === "p8") return true
  const v = rgb(run.fg)
  if (!v || hued(run.fg)) return false
  const light = (v[0] + v[1] + v[2]) / 3
  return light > 70 && light < 200
}

const inked = (row: ScreenRow) => row.filter((run) => run.text.trim() !== "")
const allGrey = (row: ScreenRow): boolean => inked(row).length > 0 && inked(row).every(grey)
const greyLed = (row: ScreenRow): boolean => {
  const first = inked(row)[0]
  return first?.fg !== undefined && grey(first)
}
const unpilled = (row: ScreenRow): ScreenRow =>
  row[0]?.bg === undefined ? row.filter((run) => run.bg === undefined || hued(run.bg)) : row
function numbered(row: ScreenRow): { no: string; text: string } | null {
  const lead = row.findIndex((run) => run.text.trim() !== "")
  const first = row[lead]
  if (!first?.dim || !/^\s*\d+\s*$/.test(first.text)) return null
  return { no: first.text.trim(), text: textOf(row.slice(lead + 1)).trimEnd() }
}
const NOTE_INDENT = /^ {2}\S/
const banded = (row: ScreenRow): boolean => row[0]?.bg !== undefined
function tone(color: string | undefined): "green" | "red" | null {
  if (color === "p2" || color === "p10") return "green"
  if (color === "p1" || color === "p9") return "red"
  const v = rgb(color)
  if (!v || !hued(color)) return null
  return v[1] > v[0] ? "green" : "red"
}
const diffTint = (row: ScreenRow): "add" | "del" | null => {
  const side = tone(row.find((run) => tone(run.bg))?.bg)
  return side === "green" ? "add" : side === "red" ? "del" : null
}

function append(into: ScreenInline[], piece: ScreenInline): void {
  const last = into.at(-1)
  if (last && last.bold === piece.bold && last.code === piece.code)
    into[into.length - 1] = { ...last, text: last.text + piece.text }
  else if (piece.text !== "") into.push(piece)
}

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

function partsOf(rows: readonly ScreenRow[], truecolor: boolean): ScreenPart[] {
  const parts: ScreenPart[] = []
  let open: ScreenInline[] | null = null
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i] as ScreenRow
    const text = textOf(row).slice(LEAD).trimEnd()
    const last = parts.at(-1)
    if (text === "") {
      open = null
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
    const code = (truecolor && row.some((run) => /^p\d+$/.test(run.fg ?? ""))) || (last?.kind === "code" && !open)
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
  | { kind: "user" | "text"; rows: ScreenRow[]; partial?: true; queued?: true }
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

const MODES: readonly (readonly [RegExp, ScreenMode])[] = [
  [/\bplan mode on\b/, "plan"],
  [/\baccept edits on\b/, "acceptEdits"],
  [/\bbypass permissions on\b/, "bypass"],
  [/\bauto mode on\b/, "auto"],
]
function typedDraft(screen: readonly ScreenRow[], lastRule: number): string {
  let top = lastRule - 1
  while (top >= 0 && !RULE.test(textOf(screen[top] as ScreenRow))) top--
  const box = screen.slice(top + 1, lastRule)
  if (top < 0 || !textOf(box[0] ?? []).startsWith("❯")) return ""
  const hint = inked(box[0] ?? []).filter((run) => run.text.trim() !== "❯")
  if (hint.length > 0 && hint.every(grey)) return ""
  return box
    .map((row) => textOf(row).slice(2).trimEnd())
    .join("\n")
    .trim()
}

const INTERRUPTIBLE = /·\s*(?:esc|ctrl\+c)(?:\s|…|$)|\b(?:esc|ctrl\+c) to inter/
const OWN_ROWS = 8
const BOXED = /^\s*[╭│╰]/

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
    const notice = /^\s{4,}/.test(text) && text.length >= width - 2
    const boxed = BOXED.test(text)
    if (!notice && !boxed && !/^\s*⎿/.test(text)) break
    if (notice || boxed) end = i
  }
  return { end, status: null }
}

const MENU_LOOK_UP = 40
const OWN_RESULT = /^Allowed by auto mode$/
const QUEUED_HINT = /\bto send now$/
const OWN_HANG = /^\d+ skills? available$/
const DASHES = /^╌{10,}/
const CHECKBOX = /^\[([ ✔✓x])\] /
const OWN_MENU_ROW = /^(?:Tip: |←)/

function optionWords(row: ScreenRow, from: number): { label: string; aside: string } {
  const last = inked(row).at(-1)
  const text = textOf(row)
  const cut = last && grey(last) && /^\s*·\s/.test(last.text) ? text.lastIndexOf(last.text) : text.length
  return {
    label: text
      .slice(from, cut)
      .trim()
      .replace(/^\d+\.\s+/, ""),
    aside: text
      .slice(cut)
      .replace(/^\s*·\s*/, "")
      .trim(),
  }
}

const TAB = /([☐☒✔]) (.+?)(?=\s+[☐☒✔] |\s*→?\s*$)/g

function tabsOf(row: ScreenRow): ScreenMenuTab[] {
  const text = textOf(row)
  let from = 0
  let lit = -1
  for (const run of row) {
    if (hued(run.bg)) lit = from + run.text.search(/\S/)
    from += run.text.length
  }
  const found = [...text.matchAll(TAB)]
  const current = found.findIndex((tab) => tab.index === lit)
  return found.map((tab, i) => ({
    label: (tab[2] as string).trim(),
    keys: (i > current ? "\x1b[C" : "\x1b[D").repeat(current === -1 ? 0 : Math.abs(i - current)),
    ...(i === current && { current: true as const }),
    ...(tab[1] === "☒" && { done: true as const }),
  }))
}

function menuOf(rows: readonly ScreenRow[]): { start: number; menu: ScreenMenu } | null {
  const line = (i: number): string => textOf(rows[i] as ScreenRow).trimEnd()
  const isCursor = (row: ScreenRow): boolean => {
    const first = inked(row)[0]
    return first?.text.trim() === "❯" && hued(first.fg)
  }
  const anchor = rows.findIndex(isCursor)
  if (anchor === -1) return null
  const numbered = rows.findIndex(
    (_, i) => i !== anchor && /^\s*\d+\. /.test(line(i)) && Math.abs(i - anchor) < MENU_LOOK_UP,
  )
  const sample = /^\s*❯?\s*\d+\. /.test(line(anchor)) || numbered === -1 ? anchor : numbered
  const labelCol = line(sample).search(/[^\s❯]/)
  const lead = (text: string): string => text.slice(0, labelCol).replace("❯", " ")
  const within = (text: string): boolean => text.trim() !== "" && (RULE.test(text.trim()) || lead(text).trim() === "")
  let top = anchor
  while (top > 0 && within(line(top - 1))) top--
  while (top < anchor && (line(top).search(/[^\s❯]/) !== labelCol || RULE.test(line(top).trim()))) top++
  const options: { -readonly [K in keyof ScreenMenuOption]: ScreenMenuOption[K] }[] = []
  let current = 0
  for (let i = top; i < rows.length && within(line(i)); i++) {
    const text = line(i)
    if (RULE.test(text.trim())) continue
    const row = rows[i] as ScreenRow
    const at = text.search(/[^\s❯]/)
    const last = options.at(-1)
    if (at > labelCol && last && allGrey(row)) {
      last.detail = `${last.detail ? `${last.detail} ` : ""}${text.trim()}`
      continue
    }
    if (isCursor(row)) current = options.length
    const { label, aside } = optionWords(row, at)
    const box = label.match(CHECKBOX)
    options.push({
      label: box ? label.slice(box[0].length) : label,
      keys: "",
      ...(aside ? { detail: aside } : {}),
      ...(box ? { checked: box[1] !== " " } : {}),
    })
  }
  if (options.length < 2) return null
  for (const [i, option] of options.entries()) {
    option.keys = `${(i > current ? "\x1b[B" : "\x1b[A").repeat(Math.abs(i - current))}\r`
    if (i === current) option.current = true
  }
  let start = top
  for (let i = top - 1; i >= 0 && i >= top - MENU_LOOK_UP; i--) {
    if (RULE.test(line(i).trim())) {
      start = i
      break
    }
  }
  const above = (start === top ? [top - 1, top - 2] : Array.from({ length: top - start - 1 }, (_, k) => start + 1 + k))
    .filter((i) => i >= 0)
    .sort((a, b) => a - b)
    .filter((i) => {
      const text = line(i).trim()
      return (
        text !== "" &&
        !DASHES.test(text) &&
        !OWN_MENU_ROW.test(text) &&
        !(rows[i] as ScreenRow).some((run) => hued(run.bg))
      )
    })
  const titleRow = above.find((i) => inked(rows[i] as ScreenRow).every((run) => run.bold)) ?? above.at(-1)
  if (start === top && titleRow !== undefined) start = Math.min(...above)
  const bar = rows.slice(start, top).find((row) => textOf(row).trimStart().startsWith("←"))
  const tabs = bar ? tabsOf(bar) : []
  return {
    start,
    menu: {
      title: titleRow === undefined ? "" : line(titleRow).trim(),
      ...(tabs.length > 1 && { tabs }),
      body: above.filter((i) => i !== titleRow).map((i) => line(i).trim()),
      options,
    },
  }
}

export function parseClaudeScreen(screen: readonly ScreenRow[]): ScreenChat {
  const found = menuOf(screen)
  const rows = found ? screen.slice(0, found.start) : screen
  const menu = found?.menu ?? null
  const { end, status } = frame(rows)
  const truecolor = screen.some((row) => row.some((run) => run.fg?.startsWith("#")))
  const drafts: Draft[] = []
  let blankBefore = true
  const width = Math.max(...screen.map((row) => textOf(row).length))
  for (const raw of rows.slice(0, end)) {
    const row = unpilled(raw)
    const text = textOf(row).trimEnd()
    if (text.search(/\S/) > width / 3 && text.length >= width - 2) continue
    const cur = drafts.at(-1)
    if (text === "") {
      if (cur?.kind === "user" || cur?.kind === "text") cur.rows.push(row)
      blankBefore = true
      continue
    }
    const wasBlank = blankBefore
    blankBefore = false
    if (LOGO.test(text)) continue
    if (cur?.kind === "user" && QUEUED_HINT.test(text)) {
      for (let i = drafts.length - 1; i >= 0; i--) {
        const draft = drafts[i] as Draft
        if (draft.kind !== "user") break
        draft.queued = true
      }
      continue
    }
    if (/^[❯!] /.test(text) && banded(row)) {
      drafts.push({ kind: "user", rows: [row] })
      continue
    }
    if (!/^\s*⎿/.test(text) && /^[⏺● ] \S/.test(text) && row[0]?.text.length === 1 && row[0].fg && grey(row[0])) {
      drafts.push(newTool("", text.slice(LEAD), "running"))
      continue
    }
    if (/^[⏺●] /.test(text)) {
      const lit = tone(row[0]?.fg)
      const call = text.match(TOOL)
      const named = call && row.some((run) => run.bold && run.text.trim() === call[1])
      const state = lit === "green" ? "ok" : lit === "red" ? "failed" : "running"
      if (call && named) drafts.push(newTool(call[1] as string, (call[2] as string).replace(/\)$/, ""), state))
      else drafts.push({ kind: "text", rows: [row] })
      continue
    }
    const hang = text.match(/^\s*⎿\s*(.*)$/)
    if (hang) {
      const hung = (hang[1] as string).replace(HINT, "")
      if (cur?.kind === "user" || cur?.kind === "text") {
        if (hung && !OWN_HANG.test(hung)) drafts.push({ kind: "note", text: hung })
        continue
      }
      let tool = cur?.kind === "tool" ? cur : null
      if (!tool) {
        const made = newTool("", cur?.kind === "note" ? cur.text : "", "running")
        if (cur?.kind === "note") drafts.pop()
        drafts.push(made)
        tool = made as Extract<Draft, { kind: "tool" }>
      }
      tool.hung = true
      const said = (hang[1] as string).replace(HINT, "")
      if (said && !OWN_RESULT.test(said)) tool.result.push(said)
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
      } else drafts.push({ kind: "note", text: text.trim().replace(HINT, "") })
      continue
    }
    if (cur?.kind === "note" && !wasBlank && allGrey(row)) cur.text = `${cur.text} ${text.trim()}`
    else if (wasBlank && greyLed(row) && !banded(row) && NOTE_INDENT.test(text))
      drafts.push({ kind: "note", text: text.trim().replace(HINT, "") })
    else if (cur?.kind === "user" && banded(row)) cur.rows.push(row)
    else if (cur?.kind === "text") cur.rows.push(row)
    else drafts.push({ kind: "text", rows: [row], partial: true })
  }
  const blocks = drafts.flatMap((draft): ScreenBlock[] => {
    if (draft.kind === "note") return [draft]
    if (draft.kind === "tool") {
      if (draft.tool.name === "" && draft.tool.arg === "") return []
      const signed = draft.diff.some((line) => line.kind !== "ctx")
      const diff = signed
        ? draft.diff.map((line) => (line.kind === "ctx" ? { ...line, text: line.text.replace(/^ /, "") } : line))
        : draft.diff
      return [{ ...draft.tool, result: draft.result, diff }]
    }
    const parts = partsOf(draft.rows, truecolor)
    if (parts.length === 0) return []
    if (draft.kind === "user") return [{ kind: "user", parts, ...(draft.queued ? { queued: true as const } : {}) }]
    return [{ kind: "text", parts, ...(draft.partial ? { partial: true as const } : {}) }]
  })
  const lines = screen.map(textOf)
  const lastRule = lines.map((line) => RULE.test(line)).lastIndexOf(true)
  const footer = lines.slice(lastRule + 1).join(" ")
  const working = status?.working === true || INTERRUPTIBLE.test(footer)
  const resting = status !== null && !working
  const settled = resting
    ? blocks.map((block) =>
        block.kind === "tool" && block.state === "running" ? { ...block, state: "ok" as const } : block,
      )
    : blocks
  const mode = lastRule === -1 ? undefined : (MODES.find(([said]) => said.test(footer))?.[1] ?? "ask")
  const draft = menu ? "" : typedDraft(screen, lastRule)
  return { blocks: settled, status, menu, working, ...(mode ? { mode } : {}), ...(draft ? { draft } : {}) }
}
