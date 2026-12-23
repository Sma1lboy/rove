import type { Nodes, Root } from "mdast"
import { rawOf } from "./ast.ts"
import { type Grid, type Style, delimiterRow, width } from "./print.ts"

type Draft = { -readonly [K in keyof Style]: Style[K] }

function gridOf(raw: string): Grid | undefined {
  const lines = raw.split("\n").map((line) => line.trim())
  const rule = lines[1] ?? ""
  const padded = lines.some((line, i) => i !== 1 && / {2,}\|/.test(line)) || /-{4,}/.test(rule)
  const even = (measure: (text: string) => number) => lines.every((line) => measure(line) === measure(rule))
  const measure = even((text) => text.length) ? (text: string) => text.length : even(width) ? width : undefined
  if (!padded || !measure || !/^\|.*\|$/.test(rule)) return undefined
  const cells = rule.slice(1, -1).split("|")
  return { widths: cells.map((cell) => cell.length - 2), measure, tight: !/ /.test(rule) }
}

export function styleOf(root: Root, src: string): Style {
  const out: Draft = {}
  const visit = (node: Nodes): void => {
    const raw = rawOf(node, src)
    if (node.type === "list" && !node.ordered) out.bullet ??= /^[-*+]/.exec(raw)?.[0] as Style["bullet"]
    else if (node.type === "list") out.ordered ??= /^\d+([.)])/.exec(raw)?.[1] as Style["ordered"]
    else if (node.type === "emphasis") out.emphasis ??= raw[0] === "_" ? "_" : "*"
    else if (node.type === "strong") out.strong ??= raw[0] === "_" ? "_" : "*"
    else if (node.type === "thematicBreak") out.rule ??= raw.trim()
    else if (node.type === "code") out.fence ??= raw.trimStart()[0] === "~" ? "~" : "`"
    else if (node.type === "heading") {
      out.setext ??= !raw.startsWith("#")
      if (!out.setext) out.closeAtx ??= /[^\\]#+[ \t]*$/.test(raw.replace(/^#+/, ""))
    } else if (node.type === "table" && out.delimiter === undefined) {
      out.grid = gridOf(raw)
      out.delimiter = raw.split("\n")[1]?.trim()
    }
    if ("children" in node) for (const child of node.children) visit(child)
  }
  visit(root)
  out.dollar = src.includes("\\$")
  return out
}

export const columnsOf = (delimiter: string): string =>
  delimiterRow(
    delimiter
      .replace(/^\||\|$/g, "")
      .split("|")
      .map((cell) => {
        const text = cell.trim()
        const left = text.startsWith(":")
        const right = text.endsWith(":")
        return left && right ? "center" : right ? "right" : left ? "left" : null
      }),
  )
