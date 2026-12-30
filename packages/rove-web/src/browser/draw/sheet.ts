export interface Part {
  readonly tag: string
  readonly attrs: Readonly<Record<string, string>>
  readonly css: string
  readonly place: string
  readonly kids: (Part | string)[]
  readonly paints: boolean
}

export const escaped = (text: string): string =>
  text
    // biome-ignore lint/suspicious/noControlCharactersInRegex: XML refuses these characters
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
    .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "\ufffd")
    .replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

export const part = (
  tag: string,
  css: string,
  place: string,
  paints: boolean,
  kids: (Part | string)[] = [],
  attrs: Readonly<Record<string, string>> = {},
): Part => ({ tag, css, place, paints, kids, attrs })

export function sheetOf() {
  const names = new Map<string, string>()
  const extra: string[] = []
  const nameOf = (css: string): string => {
    let name = names.get(css)
    if (!name) {
      name = `rv${names.size.toString(36)}`
      names.set(css, name)
    }
    return name
  }
  const write = (one: Part | string): string => {
    if (typeof one === "string") return one
    const inside = one.kids.map(write).join("")
    if (!one.paints && inside === "") return ""
    const attrs = Object.entries(one.attrs).map(([name, value]) => ` ${name}="${escaped(value)}"`)
    const looks = `${one.css ? ` class="${nameOf(one.css)}"` : ""}${one.place ? ` style="${escaped(one.place)}"` : ""}`
    return `<${one.tag}${looks}${attrs.join("")}>${inside}</${one.tag}>`
  }
  return {
    write,
    rule: (css: string, pseudo: string, of: string) => {
      extra.push(`.${nameOf(css)}::${pseudo}{${of}}`)
    },
    text: () => [...[...names].map(([css, name]) => `.${name}{${css}}`), ...extra].join("\n"),
  }
}
