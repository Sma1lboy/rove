import { document } from "../dom/document.ts"
import { hooks } from "../dom/hooks.ts"
import type { Range } from "../dom/selection.ts"

const PRE = /^(pre|break-spaces)/
const KEPT = /^(p|h[1-6]|ul|ol|li|pre|code|blockquote|table|tbody|thead|tr|td|th|strong|b|em|i|del|s|a|br)$/

const style = (el: any) => hooks.computed(el)
const gone = (el: any) => style(el).display === "none"
// user-select is inherited, so only the text's own parent says whether it is part of a selection.
const unselectable = (node: any) => style(node.parentNode)["user-select"] === "none"
const isBlock = (el: any) => /^(?!inline|contents)./.test(style(el).display ?? "")

// Besides starting a new line at each block, Chromium puts an empty line after a paragraph, and
// one more where an empty <output> taken out of the flow stands, as beside a code block's copy button.
const spacer = (el: any) => el.localName === "output" && !el.textContent && style(el).position === "absolute"

function slice(range: Range, node: any): string {
  const from = node === range.startContainer ? range.startOffset : 0
  return node.str.slice(from, node === range.endContainer ? range.endOffset : undefined)
}

const chain = (node: any): any[] => {
  const all: any[] = []
  for (let el = node.parentNode; el?.nodeType === 1; el = el.parentNode) all.push(el)
  return all
}

/** The text of a range as Chromium's copy and Selection.toString give it. */
export function plainText(range: Range): string {
  let out = ""
  let last: any[] | null = null
  let spaced = false
  const add = (node: any) => {
    const part = slice(range, node)
    const up = chain(node)
    // A range that ends before a block's first character still ends the line before it.
    const ends = !part && node === range.endContainer && node !== range.startContainer
    if ((!part && !ends) || unselectable(node) || up.some(gone)) return
    const block = up.find(isBlock)
    if (!ends && !part.trim() && node.parentNode === block && !PRE.test(style(block)["white-space"] ?? "")) return
    if (last) {
      const before = last.find(isBlock)
      if (before !== block) {
        const cell = /^t[dh]$/
        const row = before?.parentNode === block?.parentNode && cell.test(block?.localName) && cell.test(before.localName)
        out += row ? "\t" : "\n"
        if (!row && last.some((el) => el.localName === "p" && !up.includes(el))) out += "\n"
        if (spaced) out += "\n"
      }
    }
    spaced = false
    last = up
    out += part
  }
  const walk = (node: any) => {
    if (node.parentNode && !range.intersectsNode(node)) return
    if (node.nodeType === 3) return add(node)
    if (node.nodeType !== 1) return
    spaced ||= spacer(node)
    for (let c = node.first; c; c = c.next) walk(c)
  }
  if (range.commonAncestorContainer) walk(range.commonAncestorContainer)
  return out
}

const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")

/** The range as HTML that keeps its formatting: paragraphs, emphasis, links, lists, tables, code. */
export function htmlOf(range: Range): string {
  const top = range.commonAncestorContainer
  if (!top) return ""
  const tag = (el: any, inner: string) => {
    const name = el.localName
    if (name === "br") return "<br>"
    if (!inner) return ""
    if (!KEPT.test(name)) return isBlock(el) ? `<div>${inner}</div>` : inner
    const href = name === "a" ? el.getAttribute("href") : null
    return `<${name}${href ? ` href="${escape(href).replaceAll('"', "&quot;")}"` : ""}>${inner}</${name}>`
  }
  const walk = (node: any): string => {
    if (!range.intersectsNode(node)) return ""
    if (node.nodeType === 3) return unselectable(node) ? "" : escape(slice(range, node))
    if (node.nodeType !== 1 || gone(node) || node.localName === "svg") return ""
    let inner = ""
    for (let c = node.first; c; c = c.next) inner += walk(c)
    return tag(node, inner)
  }
  let html = ""
  if (top.nodeType === 3) html = escape(slice(range, top))
  else for (let c = top.first; c; c = c.next) html += walk(c)
  // What surrounds the whole selection still says how it looks.
  for (let el = top.nodeType === 3 ? top.parentNode : top; el && el !== document.body; el = el.parentNode) {
    if (el.getAttribute?.("data-quote-to") != null) break
    if (KEPT.test(el.localName)) html = tag(el, html)
  }
  return `<meta charset="utf-8">${html}`
}
