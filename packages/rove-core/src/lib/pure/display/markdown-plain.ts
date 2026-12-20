const FENCE = /^ {0,3}(`{3,}|~{3,})/
const HEADING = /^ {0,3}#{1,6}(?:[ \t]+|$)/
const CLOSING_HASHES = /[ \t]+#+[ \t]*$/
const QUOTE = /^ {0,3}(?:>[ \t]?)+/
const BULLET = /^([ \t]*)(?:[-*+]|\d{1,9}[.)])[ \t]+(?![ \t])(?:\[[ xX]\][ \t]+)?/
const MEASURE = /^[ \t]*-[ \t]*\d+(?:\.\d+)?[ \t]*(?:度|°|℃|℉|%|‰)/
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/
const TABLE_DELIMITER = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)+\|?[ \t]*$/
const PIPED = /^ {0,3}\|.*\|[ \t]*$/
const CODE_SPAN = /(`+)(?!`)(.+?)(?<!`)\1(?!`)/g
const ESCAPED = /\\([!-/:-@[-`{-~])/g
const HELD = /\uE000(\d+)\uE001/g
const holder = (held: string[], text: string): string => `\uE000${held.push(text) - 1}\uE001`
const DEST = String.raw`(?:[^()\s]|\([^()\s]*\))*`
const LINK = new RegExp(
  String.raw`!?\[([^\[\]]*(?:\[[^\[\]]*\][^\[\]]*)*)\]\(\s*(?:<[^<>\n]*>|${DEST})(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)`,
  "g",
)
const CUT_TARGET = /(?<![\w/])!?\[([^\[\]]*)\]\([^)]*$/
const CUT_TEXT = /(?<![\w/])!?\[[^\[\]]*$/
const AUTOLINK = /<((?:https?|mailto):[^\s<>]+)>/g
const EMPHASIS: readonly RegExp[] = [
  /(?<![\w/\\])\*\*(?![\s/])(.+?)(?<![\s/])\*\*(?![\w/])/g,
  /(?<![\p{L}\p{N}_/])__(?![\s/])(.+?)(?<![\s/])__(?![\p{L}\p{N}_/])/gu,
  /~~(?!\s)(.+?)(?<!\s)~~/g,
  /(?<![A-Za-z0-9*/])\*(?![\s*./])(.+?)(?<![\s*/])\*(?![A-Za-z0-9*/])/g,
  /(?<![\p{L}\p{N}_/])_(?![\s_./])(.+?)(?<![\s_/])_(?![\p{L}\p{N}_/])/gu,
]

function inline(line: string, held: string[]): string {
  let out = line
    .replace(CODE_SPAN, (_, _ticks: string, code: string) => holder(held, code))
    .replace(ESCAPED, (_, c: string) => holder(held, c))
  out = out.replace(LINK, "$1").replace(AUTOLINK, "$1")
  for (let pass = 0; pass < 3; pass++) {
    const before = out
    for (const rule of EMPHASIS) out = out.replace(rule, "$1")
    if (out === before) break
  }
  return out
}

function tableRow(line: string, held: string[]): string {
  return line
    .trim()
    .replace(/^\||\|$/g, "")
    .replace(CODE_SPAN, (whole) => holder(held, whole))
    .split("|")
    .map((cell) => inline(cell.replace(HELD, (_, i) => held[Number(i)] ?? "").trim(), held))
    .join(" ")
}

function blockText(line: string, held: string[]): string {
  let out = line
  if (HEADING.test(out)) out = out.replace(HEADING, "").replace(CLOSING_HASHES, "")
  out = out.replace(QUOTE, "")
  if (!MEASURE.test(out)) out = out.replace(BULLET, "$1")
  return inline(out, held)
}

export function markdownAsPlain(text: string, budget: number): string {
  const held: string[] = []
  const out: string[] = []
  const lines = text.split("\n")
  let fence: string | null = null
  let table = false
  let length = 0
  for (let i = 0; i < lines.length && length < budget; i++) {
    const full = lines[i] ?? ""
    const line =
      full.length > budget - length
        ? full
            .slice(0, budget - length)
            .replace(CUT_TARGET, "$1")
            .replace(CUT_TEXT, "")
        : full
    const mark = FENCE.exec(line)?.[1]
    if (fence !== null) {
      if (mark && mark[0] === fence[0] && mark.length >= fence.length && line.trim() === mark) fence = null
      else out.push(line)
    } else if (mark) {
      fence = mark
      table = false
      continue
    } else if (TABLE_DELIMITER.test(line)) {
      table = true
      continue
    } else if (RULE.test(line)) {
      continue
    } else {
      table = table && line.includes("|")
      const header = line.includes("|") && TABLE_DELIMITER.test(lines[i + 1] ?? "")
      out.push(table || header || PIPED.test(line) ? tableRow(line, held) : blockText(line, held))
    }
    length += (out.at(-1)?.length ?? 0) + 1
  }
  return out.join("\n").replace(HELD, (_, i) => held[Number(i)] ?? "")
}

const CUT_BULLET = /(^|\s)(?:[-*+]|\d{1,9}[.)])\s+(?=\*\*|__|~~|`|!?\[)/g
const CUT_LINK = /(?<![\w/])!?\[([^\[\]]*)\]\([^)\s…]*(…?)$/
const CUT_OPEN = /(?<![\w/])!?\[([^\[\]]*…?)$/
const CUT_MARK = /(?<![\w/])(\*\*|__|~~|`)(?=[^*_~`]*…$)/

export function clippedMarkdownAsPlain(text: string): string {
  let out = markdownAsPlain(text.replace(CUT_BULLET, "$1"), text.length)
    .replace(CUT_LINK, "$1$2")
    .replace(CUT_OPEN, "$1")
  if (out.endsWith("…")) out = out.replace(CUT_MARK, "")
  return out
}
