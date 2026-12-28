export interface Piece {
  readonly key: string
  readonly text: string
  readonly skip: number
  readonly from: number
  readonly to: number
}

export interface Part {
  readonly key: string
  readonly kind: "plain" | "list" | "table"
  readonly head: string
  readonly pieces: readonly Piece[]
}

const PIECE_CHARS = 4000

const BLANK = /^[ \t\r]*$/
const RULE = /^([-*_])[ \t]*(?:\1[ \t]*){2,}\r?$/
const MARKER = /^(?:([-+*])|\d{1,9}([.)]))( {1,4}(?! )|(?=[ \t\r]|$))/
const HEADING = /^#{1,6}(?:[ \t\r]|$)/
const INTERRUPTS = /^(?:[-+*]|1[.)])[ \t]+[^ \t\r]/
const DEFINITION =
  /^ {0,3}\[(?!\^)((?:[^[\]\\]|\\.)+)\]:[ \t]*(?:<[^<>]*>|[^\s<]\S*)(?:[ \t]+(?:"[^"]*"|'[^']*'|\([^()]*\)))?[ \t\r]*$/
const LIKE_DEFINITION = /^[\s>*+\-\d.)]*\[[^\]]+\]:/
const DELIMITER = /^\|(?:[ \t]*:?-+:?[ \t]*\|)+[ \t\r]*$/
const RAW = [
  [/^ {0,3}<(?:script|pre|style|textarea)(?:[\s>]|$)/i, /<\/(?:script|pre|style|textarea)>/i],
  [/^ {0,3}<!--/, /-->/],
  [/^ {0,3}<\?/, /\?>/],
  [/^ {0,3}<!\[CDATA\[/, /\]\]>/],
  [/^ {0,3}<![a-z]/i, />/],
] as const

const HTML =
  /^ {0,3}<\/?(?:address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:[\s>]|\/>|$)/i
const TAG_ALONE =
  /^ {0,3}<(?:\/[a-z][a-z0-9-]*|[a-z][a-z0-9-]*(?:\s+[a-z_:][\w.:-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*\s*\/?)\s*>\s*$/i

const markerOf = (line: string): string | null => {
  const found = RULE.test(line) ? null : MARKER.exec(line)
  return found && (found[1] ?? found[2] ?? null)
}

const indentOf = (line: string): number => (/^[ \t]*/.exec(line)?.[0] ?? "").replace(/\t/g, "    ").length

function textAt(line: string, next = ""): number {
  const [, mark = "", gap = ""] = /^([^ \t\r]+)([ \t]*)/.exec(line) ?? []
  if (/^[^ \t\r]+[ \t\r]*$/.test(line) && BLANK.test(next)) return Number.POSITIVE_INFINITY
  const wide = gap.replace(/\t/g, "    ").length
  return mark.length + (wide > 4 || wide === 0 ? 1 : wide)
}

function closer(line: string): ((next: string) => boolean) | null {
  const fence = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/.exec(line)?.[1]
  if (fence) {
    const end = new RegExp(`^ {0,3}${fence[0]}{${fence.length},}[ \\t\\r]*$`)
    return (next) => end.test(next)
  }
  const tex = /^ {0,3}(\$\$|\\\[)/.exec(line)?.[1]
  if (tex) {
    const end = tex === "$$" ? /\$\$[ \t\r]*$/ : /\\\][ \t\r]*$/
    // a blank line ends a formula, so it ends the wait for its closer too
    return end.test(line.slice(line.indexOf(tex) + 2)) ? null : (next) => end.test(next) || BLANK.test(next)
  }
  const raw = RAW.find(([open]) => open.test(line))
  return raw && !raw[1].test(line) ? (next) => raw[1].test(next) : null
}

interface Span {
  readonly from: number
  readonly to: number
}

const nameOf = (label: string): string =>
  label
    .replace(/[\t\n\r ]+/g, " ")
    .trim()
    .toLowerCase()
    .toUpperCase()

function definitions(lines: readonly string[], fenced: readonly boolean[]): ReadonlyMap<string, string> | null {
  const found = new Map<string, string>()
  let after = true
  for (const [i, line] of lines.entries()) {
    const own: RegExpExecArray | null = !fenced[i] && after ? DEFINITION.exec(line) : null
    const next = lines[i + 1] ?? ""
    if (own) {
      const name = nameOf(own[1] as string)
      if (found.has(name) || !(BLANK.test(next) || DEFINITION.test(next))) return null
      found.set(name, line.trim())
    } else if (!fenced[i] && LIKE_DEFINITION.test(line)) return null
    after = own !== null || BLANK.test(line)
  }
  return found
}

function definedFor(text: string, defined: ReadonlyMap<string, string>): string {
  if (defined.size === 0) return ""
  const used = new Set([...text.matchAll(/\[((?:[^[\]\\]|\\.)+)\]/gs)].map(([, label]) => nameOf(label as string)))
  const own = [...used].flatMap((name) => defined.get(name) ?? [])
  return own.length ? `\n\n${own.join("\n")}` : ""
}

function spansOf(lines: readonly string[]) {
  const spans: Span[] = []
  const fenced: boolean[] = []
  let from = 0
  let inside: ((next: string) => boolean) | null = null
  let text = 0
  let blank = false
  let html = false
  let code = false
  let listed: string | null = null
  const alone = (i: number) => !html && HEADING.test(lines[i] ?? "")
  for (const [i, line] of lines.entries()) {
    fenced.push(inside !== null)
    if (inside) {
      if (inside(line)) inside = null
      continue
    }
    if (BLANK.test(line)) {
      blank = true
      html = false
      continue
    }
    const marker = markerOf(line)
    const list = text > 0
    const starts = blank
      ? !/^[ \t]/.test(line) && !(marker && (code || (list && (listed === null || marker === listed))))
      : alone(i) || (alone(i - 1) && !/^[ \t]/.test(line)) || (!html && !list && marker && INTERRUPTS.test(line))
    if (starts && i > from) {
      spans.push({ from, to: i })
      from = i
      text = 0
    }
    const raw = RAW.some(([open]) => open.test(line))
    const bare = !raw && !HTML.test(line) && TAG_ALONE.test(line)
    const tag = raw || bare || HTML.test(line)
    if (tag && !html && !starts && (list || (bare && !blank && i > from))) return null
    const odd = !marker && text === 0 && /^ {1,3}(?=\S)/.exec(line)?.[0].length
    if (odd && markerOf(line.trimStart())) {
      text = odd + textAt(line.trimStart(), lines[i + 1])
      listed = null
    } else if (marker) {
      if (!list || starts) listed = marker
      else if (marker !== listed) listed = null
      text = textAt(line, lines[i + 1])
    } else if (indentOf(line) < text || text === 0) {
      inside = html ? null : closer(line)
      if (inside) fenced[i] = true
      if (markerOf(line.trimStart())) listed = null
      if (inside || blank || /^ {0,3}(?:>|#{1,6}(?:[ \t\r]|$)|([-*_])[ \t]*(?:\1[ \t]*){2,}\r?$)/.test(line)) text = 0
    }
    blank = false
    html ||= tag && !raw
    code = text === 0 && indentOf(line) > 3
  }
  spans.push({ from, to: lines.length })
  return { spans, fenced, open: inside !== null }
}

const pipes = (line: string): number => line.replace(/\\\|/g, "").split("|").length

function rowsOf(lines: readonly string[], { from, to }: Span): readonly number[] | null {
  const [head = "", rule = ""] = lines.slice(from, to)
  if (!DELIMITER.test(rule) || !head.startsWith("|") || !/\|[ \t\r]*$/.test(head) || pipes(head) !== pipes(rule))
    return null
  const rows: number[] = []
  for (let i = from + 2; i < to; i++) {
    const line = lines[i] as string
    if (line.startsWith("|")) rows.push(i)
    else if (!BLANK.test(line)) return null
  }
  return rows
}

function itemsOf(
  lines: readonly string[],
  { from, to }: Span,
): { starts: readonly number[]; loose: boolean; apart: ReadonlyMap<number, number> } | null {
  const marker = markerOf(lines[from] as string)
  if (!marker) return null
  const starts: number[] = []
  const apart = new Map<number, number>()
  let latest = 0
  let blanks = false
  let loose = false
  let text = 0
  let end = to
  while (BLANK.test(lines[end - 1] as string)) end--
  for (let i = from; i < end; i++) {
    const line = lines[i] as string
    if (BLANK.test(line)) {
      blanks = true
      continue
    }
    if (/^[ \t]/.test(line)) {
      if (indentOf(line) < text) return null
      continue
    }
    text = textAt(line, lines[i + 1])
    if (markerOf(line) !== marker) return null
    apart.set(i, latest)
    if (i > from && BLANK.test(lines[i - 1] as string)) {
      loose = true
      latest = i
    }
    starts.push(i)
  }
  apart.set(to, latest)
  return blanks && !loose ? null : { starts, loose, apart }
}

export function sumOf(line: string): number {
  let sum = 0
  for (let i = 0; i < line.length; i++) sum = (sum * 31 + line.charCodeAt(i)) | 0
  return sum
}

const settles = (line: string): boolean => (sumOf(line) & 7) === 0

function cut(
  lines: readonly string[],
  starts: readonly number[],
  to: number,
  least: number,
  whole: (from: number, to: number) => boolean = () => true,
): Span[] {
  const spans: Span[] = []
  let from = starts[0] as number
  let chars = 0
  let at = from
  for (const start of starts.slice(1)) {
    for (; at < start; at++) chars += (lines[at] as string).length + 1
    if (chars < least || !(chars > least * 3 || settles(lines[start] as string)) || !whole(from, start)) continue
    spans.push({ from, to: start })
    from = start
    chars = 0
  }
  const last = spans.at(-1)
  if (last && !whole(from, to)) spans[spans.length - 1] = { from: last.from, to }
  else spans.push({ from, to })
  return spans
}

export function piecesOf(source: string, least = PIECE_CHARS): readonly Part[] | null {
  if (/\[\^|\r(?!\n)/.test(source)) return null
  const lines = source.split("\n")
  const blocks = spansOf(lines)
  if (!blocks) return null
  const { spans, fenced, open } = blocks
  const defined = definitions(lines, fenced)
  if (defined === null || (open && defined.size > 0)) return null
  const used = new Map<string, number>()
  const named = (text: string): string => {
    const nth = used.get(text) ?? 0
    used.set(text, nth + 1)
    return `${nth}:${text}`
  }
  const piece = ({ from, to }: Span, above = ""): Piece => {
    const own = above + lines.slice(from, to).join("\n")
    return { key: named(own), text: own + definedFor(own, defined), skip: from - (above ? 2 : 0), from: from + 1, to }
  }
  const parts: Part[] = []
  let plain: number[] = []
  const flush = (to: number) => {
    if (plain.length === 0) return
    for (const span of cut(lines, plain, to, least)) {
      const own = piece(span)
      parts.push({ key: own.key, kind: "plain", head: "", pieces: [own] })
    }
    plain = []
  }
  let splits = 0
  for (const span of spans) {
    const { from, to } = span
    let chars = 0
    for (let i = from; i < to; i++) chars += (lines[i] as string).length + 1
    const rows = chars > least ? rowsOf(lines, span) : null
    const items = chars > least && !rows ? itemsOf(lines, span) : null
    if (rows?.length) {
      flush(from)
      const head = `${lines[from]}\n${lines[from + 1]}\n`
      const pieces = cut(lines, rows, to, least).map((one) => piece(one, head))
      parts.push({ key: `table ${splits++}`, kind: "table", head: head + definedFor(head, defined), pieces })
    } else if (items) {
      flush(from)
      const whole = (a: number, b: number) => !items.loose || (items.apart.get(b) ?? 0) > a
      const pieces = cut(lines, items.starts, to, least, whole).map((one) => piece(one))
      parts.push({ key: `list ${splits++}`, kind: "list", head: lines[from] as string, pieces })
    } else plain.push(from)
  }
  flush(lines.length)
  return parts
}
