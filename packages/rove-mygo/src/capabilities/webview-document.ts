import { El } from "../dom/element.ts"
import { Txt } from "../dom/node.ts"

const G = globalThis as any
const ATTRIBUTES = `((?:"[^"]*"|'[^']*'|[^'">])*)`
const TOKEN = new RegExp(
  `<!--[\\s\\S]*?(?:-->|$)|<(style|script|textarea|title|iframe)(?=[\\s/>])${ATTRIBUTES}>([\\s\\S]*?)(?:</\\1\\s*>|$)|<(img|link|image)(?=[\\s/>])${ATTRIBUTES}>`,
  "gi",
)
const ATTRIBUTE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" }

const plain = (text: string) =>
  text.replace(/&(?:#x([\da-f]+)|#(\d+)|(amp|lt|gt|quot|apos|nbsp));/gi, (_, hex, dec, name) =>
    name ? NAMED[name.toLowerCase()]! : String.fromCodePoint(hex ? Number.parseInt(hex, 16) : +dec),
  )

// An element as the source wrote it, until somebody changes it.
class Written extends El {
  source: string | null = null
  setAttribute(name: string, value: any) {
    this.source = null
    super.setAttribute(name, value)
  }
  removeAttribute(name: string) {
    this.source = null
    super.removeAttribute(name)
  }
  get textContent() {
    return super.textContent
  }
  set textContent(text: any) {
    if (text === super.textContent) return
    this.source = null
    super.textContent = text
  }
  get outerHTML() {
    return this.source ?? super.outerHTML
  }
}

function written(source: string, tag: string, attributes: string, text = "") {
  const el = new Written(tag.toLowerCase())
  for (const [, name, double, single, bare] of attributes.matchAll(ATTRIBUTE))
    el.setAttribute(name!.toLowerCase(), plain(double ?? single ?? bare ?? ""))
  if (text) el.appendChild(new Txt(text))
  el.source = source
  return el
}

// A page's source whose styles, scripts, links, pictures and frames can be found
// and changed. Everything else stays the text it was: the web view the result
// goes to is what parses HTML.
export class SourceDocument {
  documentElement = new El("html")
  constructor(source: string) {
    let from = 0
    const upTo = (end: number) => {
      if (end > from) this.documentElement.appendChild(new Txt(source.slice(from, end)))
    }
    for (const m of source.matchAll(TOKEN)) {
      const tag = m[1] ?? m[4]
      if (!tag || /^(textarea|title)$/i.test(tag)) continue
      upTo(m.index)
      from = m.index + m[0].length
      this.documentElement.appendChild(written(m[0], tag, m[2] ?? m[5] ?? "", m[3]))
    }
    upTo(source.length)
  }
  createElement(tag: string) {
    const el = G.document.createElement(tag)
    Object.defineProperty(el, "media", { set: (value: string) => value && el.setAttribute("media", value) })
    return el
  }
  querySelector(selector: string) {
    return this.documentElement.querySelector(selector)
  }
  querySelectorAll(selector: string) {
    return this.documentElement.querySelectorAll(selector)
  }
}

export function install() {
  G.DOMParser ??= class {
    parseFromString(source: string) {
      return new SourceDocument(String(source))
    }
  }
}
