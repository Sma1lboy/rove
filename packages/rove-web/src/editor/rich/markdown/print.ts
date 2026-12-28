import type { BlockContent, InlineCode, Link, List, ListItem, Nodes, Table, Text } from "mdast"
import { gfmToMarkdown } from "mdast-util-gfm"
import { type Handle, type Options, defaultHandlers, toMarkdown } from "mdast-util-to-markdown"
import { cjkFriendlyToMarkdown } from "mdast-util-to-markdown-cjk-friendly"
import { cjkFriendlyGfmStrikethroughToMarkdown } from "mdast-util-to-markdown-cjk-friendly-gfm-strikethrough"
import { formulasIn } from "./ast.ts"
import type { Kept } from "./to-ast.ts"

export interface Grid {
  readonly widths: readonly number[]
  readonly measure: (text: string) => number
  readonly tight: boolean
}

export interface Style {
  readonly bullet?: "-" | "*" | "+"
  readonly ordered?: "." | ")"
  readonly emphasis?: "*" | "_"
  readonly strong?: "*" | "_"
  readonly fence?: "`" | "~"
  readonly rule?: string
  readonly closeAtx?: boolean
  readonly setext?: boolean
  readonly delimiter?: string
  readonly grid?: Grid
  readonly dollar?: boolean
  readonly oneLineCode?: boolean
  readonly loose?: boolean
  readonly escapeAll?: boolean
}

interface ListData {
  readonly marker?: string
  readonly pad?: number
  readonly fixed?: boolean
}

const keptOf = (node: Nodes): Kept => (node.data ?? {}) as Kept
const listOf = (node: List): ListData => (node.data ?? {}) as ListData

export const width = (text: string): number =>
  [...text].reduce(
    (sum, char) =>
      sum +
      (/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|\p{Emoji_Presentation}/u.test(
        char,
      )
        ? 2
        : 1),
    0,
  )

const reusing =
  (handle: Handle): Handle =>
  (node, parent, state, info) =>
    keptOf(node).raw ?? handle(node, parent, state, info)

const flipped: Record<string, string> = { "-": "*", "*": "-", "+": "-", ".": ")", ")": "." }

function list(style: Style): Handle {
  return (node: List, parent, state, info) => {
    const exit = state.enter("list")
    const before = state.bulletCurrent
    const wanted = listOf(node).marker ?? (node.ordered ? (style.ordered ?? ".") : (style.bullet ?? "-"))
    const siblings = (parent && "children" in parent ? parent.children : []) as Nodes[]
    const previous = siblings[siblings.indexOf(node) - 1]
    const clash = previous?.type === "list" && previous.ordered === node.ordered && state.bulletLastUsed === wanted
    const ruled = node.children.some((item) => item.children[0]?.type === "thematicBreak") && wanted === "-"
    const bullet = clash || ruled ? (flipped[wanted] as string) : wanted
    state.bulletCurrent = bullet
    const value = state.containerFlow(node, info)
    state.bulletLastUsed = bullet
    state.bulletCurrent = before
    exit()
    return value
  }
}

const listItem: Handle = (node: ListItem, over, state, info) => {
  const parent = over as List | undefined
  const data = parent ? listOf(parent) : {}
  const start = parent?.start ?? 1
  const number = data.fixed ? start : start + (parent?.children.indexOf(node) ?? 0)
  const bullet = `${parent?.ordered ? number : ""}${state.bulletCurrent ?? "-"}`
  const size = bullet.length + (data.pad ?? 1)
  const box = typeof node.checked === "boolean" ? `[${node.checked ? "x" : " "}]` : ""
  const exit = state.enter("listItem")
  const tracker = state.createTracker(info)
  tracker.move(" ".repeat(size))
  tracker.shift(size)
  const lead = box && node.children[0]?.type !== "paragraph" && node.children.length > 0
  const body = state.containerFlow(node, tracker.current())
  const text = box ? (lead ? `${box}\n\n${body}` : `${box}${body ? ` ${body}` : ""}`) : body
  exit()
  return state.indentLines(text, (line, i, blank) =>
    i > 0 ? (blank ? "" : " ".repeat(size)) + line : blank ? bullet : bullet.padEnd(size) + line,
  )
}

function inlineCode(plain: Handle): Handle {
  return (node: InlineCode, parent, state, info) => {
    const flat = node.value.replaceAll("\n", " ")
    const text = plain({ ...node, value: flat }, parent, state, info)
    const at = text.indexOf(flat)
    return flat === node.value || at < 0 ? text : text.slice(0, at) + node.value + text.slice(at + flat.length)
  }
}

function aroundFormulas(plain: Handle): Handle {
  return (node: Text, parent, state, info) => {
    let rest = node.value
    let out = ""
    const escaped = (value: string, after: string) =>
      value ? plain({ ...node, value }, parent, state, { ...info, before: out.at(-1) ?? info.before, after }) : ""
    for (const raw of formulasIn(node.value)) {
      const at = rest.indexOf(raw)
      if (at < 0) continue
      out += escaped(rest.slice(0, at), "$")
      out += raw
      rest = rest.slice(at + raw.length)
    }
    return out + escaped(rest, info.after)
  }
}

function link(plain: Handle): Handle {
  return (node: Link, parent, state, info) => {
    const auto = (node.data as { auto?: string } | undefined)?.auto
    const [only] = node.children
    if (!auto || only?.type !== "text") return plain(node, parent, state, info)
    return auto === "angle" ? `<${only.value}>` : only.value
  }
}

const delimiterCell = (align: string | null | undefined): string =>
  align === "center" ? ":-:" : align === "right" ? "--:" : align === "left" ? ":--" : "---"

export const delimiterRow = (align: Table["align"]): string => `| ${(align ?? []).map(delimiterCell).join(" | ")} |`

const escapedText: Handle = (node: Text) =>
  node.value.replace(/[!-/:-@[-`{-~]/g, (one) => (one === "(" ? one : one === "[" ? "&#91;" : `\\${one}`))

const ruleCell = (align: string | null | undefined, size: number): string => {
  const left = align === "left" || align === "center" ? ":" : ""
  const right = align === "right" || align === "center" ? ":" : ""
  return left + "-".repeat(Math.max(1, size - left.length - right.length)) + right
}

function gridded(
  node: Table,
  rows: readonly string[][],
  raws: readonly (string | undefined)[],
  style: Style,
): string[] {
  const { widths: before, measure, tight } = style.grid as Grid
  const columns = node.align?.length ?? 0
  const known = before.length === columns ? before : []
  const widths = Array.from({ length: columns }, (_, x) =>
    Math.max(3, known[x] ?? 0, ...rows.map((row) => measure(row[x] ?? ""))),
  )
  const kept = widths.length === before.length && widths.every((one, x) => one === before[x])
  const pad = (text: string, x: number) => {
    const free = (widths[x] ?? 0) - measure(text)
    const align = node.align?.[x]
    const left = align === "right" ? free : align === "center" ? Math.floor(free / 2) : 0
    return " ".repeat(left) + text + " ".repeat(free - left)
  }
  const out = rows.map((row, y) => (kept && raws[y]) || `| ${row.map(pad).join(" | ")} |`)
  const line = widths.map((size, x) => ruleCell(node.align?.[x], tight ? size + 2 : size))
  out.splice(1, 0, (kept && style.delimiter) || (tight ? `|${line.join("|")}|` : `| ${line.join(" | ")} |`))
  return out
}

function table(style: Style): Handle {
  return (node: Table, _parent, state, info) => {
    const exit = state.enter("table" as never)
    const raws = node.children.map((row) => keptOf(row).raw)
    const rows = node.children.map((row) => row.children.map((cell) => state.handle(cell, row, state, info)))
    exit()
    if (style.grid) return gridded(node, rows, raws, style).join("\n")
    const lines = rows.map((row, y) => raws[y] ?? `| ${row.join(" | ")} |`)
    lines.splice(1, 0, style.delimiter ?? delimiterRow(node.align))
    return lines.join("\n")
  }
}

function optionsFor(style: Style): Options {
  const gfm = gfmToMarkdown()
  const cjk = [cjkFriendlyToMarkdown(), cjkFriendlyGfmStrikethroughToMarkdown()] as unknown as Options[]
  const find = (name: string): Handle => {
    for (const one of [...cjk, ...(gfm.extensions ?? []), gfm].reverse() as Options[]) {
      const handle = one.handlers?.[name as keyof NonNullable<Options["handlers"]>]
      if (handle) return handle as Handle
    }
    return defaultHandlers[name as keyof typeof defaultHandlers] as Handle
  }
  const flow = ["blockquote", "code", "heading", "html", "paragraph", "thematicBreak"]
  return {
    extensions: [gfm as unknown as Options, ...cjk],
    handlers: {
      ...Object.fromEntries(flow.map((name) => [name, reusing(find(name))])),
      table: table(style),
      list: reusing(list(style)),
      listItem: reusing(listItem),
      link: link(find("link")),
      text: style.escapeAll ? escapedText : aroundFormulas(find("text")),
      ...(style.oneLineCode ? {} : { inlineCode: inlineCode(find("inlineCode")) }),
      break: (node, parent, state, info) => {
        const value = defaultHandlers.break(node, parent, state, info)
        return value === "\\\n" && (node.data as Kept | undefined)?.spaces ? "  \n" : value
      },
      ...(style.rule ? { thematicBreak: reusing(() => style.rule as string) } : {}),
    },
    unsafe: style.dollar ? [{ character: "$", inConstruct: "phrasing" }] : [],
    join: [
      (_left, right) => {
        if (style.loose) return 1
        const before = keptOf(right as Nodes).before
        return before === undefined ? undefined : before
      },
    ],
    emphasis: style.emphasis ?? "*",
    strong: style.strong ?? "*",
    fence: style.fence ?? "`",
    rule: "-",
    closeAtx: style.closeAtx ?? false,
    setext: style.setext ?? false,
  }
}

export const printBlock = (node: BlockContent, style: Style): string =>
  toMarkdown({ type: "root", children: [node] }, optionsFor(style)).replace(/\n$/, "")

const ESCAPES = [/\\([[\]!])/, /\\([_])/, /\\([:.@])/, /\\([*~`<&|>#+=-])/]

const lift = (text: string, only: readonly RegExp[]): string =>
  text.replace(/\\\\|\\./g, (pair) =>
    pair !== "\\\\" && only.some((one) => one.test(pair)) ? (pair[1] as string) : pair,
  )

export function withoutNeedlessEscapes(text: string, same: (candidate: string) => boolean): string {
  if (!/\\[^\\\n]/.test(text)) return text
  const all = lift(text, ESCAPES)
  if (all === text || same(all)) return all
  let out = text
  for (const one of ESCAPES) {
    const next = lift(out, [one])
    if (next !== out && same(next)) out = next
  }
  return out
}
