import { BLANK, type Files } from "./files.ts"

export interface Used {
  readonly families: string
  readonly weight: string
  readonly style: string
  readonly points: Set<number>
}

export interface Face {
  readonly family: string
  readonly css: string
  readonly weight: readonly [number, number]
  readonly slanted: boolean
  readonly range: string
  readonly urls: readonly string[]
}

const bare = (family: string) => family.trim().replace(/^["']|["']$/g, "")
const weightOf = (value: string): number => ({ normal: 400, bold: 700 })[value] ?? (Number.parseFloat(value) || 400)

export function covers(range: string, points: ReadonlySet<number>): boolean {
  if (!range) return true
  const spans = range.split(",").map((one) => {
    const [from = "", to] = one.trim().replace(/^U\+/i, "").split("-")
    return [
      Number.parseInt(from.replaceAll("?", "0"), 16),
      Number.parseInt(to ?? from.replaceAll("?", "F"), 16),
    ] as const
  })
  for (const point of points) if (spans.some(([from, to]) => point >= from && point <= to)) return true
  return false
}

export function fitting(faces: readonly Face[], used: Used): Face[] {
  const wanted = weightOf(used.weight)
  const slanted = used.style !== "normal"
  const off = ({ weight: [from, to] }: Face) => {
    if (wanted >= from && wanted <= to) return 0
    const near = wanted < from ? from : to
    const heavier = near > wanted
    return Math.abs(near - wanted) + (wanted > 500 === heavier ? 0 : 1000)
  }
  const all: Face[] = []
  for (const family of used.families.split(",").map(bare)) {
    const mine = faces.filter((face) => face.family === family && covers(face.range, used.points))
    const leaning = mine.filter((face) => face.slanted === slanted)
    const pool = leaning.length > 0 ? leaning : mine
    const least = Math.min(...pool.map(off))
    all.push(...pool.filter((face) => off(face) === least))
  }
  return all
}

export async function facesIn(doc: Document, files: Files): Promise<Face[]> {
  const win = doc.defaultView as (Window & typeof globalThis) | null
  if (!win) return []
  const faces: Face[] = []
  const walk = async (rules: CSSRuleList, base: string, deep: number): Promise<void> => {
    for (const rule of rules) {
      if (rule.type === 5) {
        const { style } = rule as CSSFontFaceRule
        const value = (name: string) => style.getPropertyValue(name)
        const urls = [
          ...value("src").matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)(?:\s*format\(\s*["']?([\w-]+))?/g),
        ]
          .filter((one) => !/embedded-opentype|svg/.test(one[4] ?? ""))
          .map((one) => new URL((one[1] ?? one[2] ?? one[3] ?? "").trim(), base).href)
        const [from = 400, to = from] = (value("font-weight") || "400").split(/\s+/).map(weightOf)
        const kept = [
          "font-weight",
          "font-style",
          "font-stretch",
          "unicode-range",
          "font-feature-settings",
          "size-adjust",
          "ascent-override",
          "descent-override",
          "line-gap-override",
        ]
        faces.push({
          family: bare(value("font-family")),
          css: ["font-family", ...kept].map((name) => value(name) && `${name}:${value(name)};`).join(""),
          weight: [from, to],
          slanted: /italic|oblique/.test(value("font-style")),
          range: value("unicode-range"),
          urls,
        })
      } else if ("styleSheet" in rule) {
        const linked = rule as CSSImportRule
        if (linked.styleSheet) await sheet(linked.styleSheet, new URL(linked.href, base).href, deep + 1)
      } else if ("cssRules" in rule && rule.type !== 1) await walk((rule as CSSGroupingRule).cssRules, base, deep)
    }
  }
  const sheet = async (one: CSSStyleSheet, base: string, deep = 0): Promise<void> => {
    if (deep > 4) return
    let rules: CSSRuleList | null = null
    try {
      rules = one.cssRules
    } catch {
      const text = await files.text(base)
      if (!text) return
      for (const [, to = ""] of text.matchAll(/@import\s+(?:url\()?\s*["']?([^"')\s;]+)/g)) {
        const next = new URL(to, base).href
        const inner = await files.text(next)
        if (inner) await parsed(inner, next)
      }
      return parsed(text, base)
    }
    await walk(rules, base, deep)
  }
  const parsed = async (text: string, base: string) => {
    if (!text.includes("@font-face")) return
    const made = new win.CSSStyleSheet()
    made.replaceSync(text.replace(/@import[^;]+;/g, ""))
    await walk(made.cssRules, base, 0)
  }
  await Promise.all([...doc.styleSheets].map((one) => sheet(one, one.href ?? doc.baseURI).catch(() => {})))
  return faces
}

export const hasUnread = (doc: Document, faces: readonly Face[], used: Iterable<Used>): boolean => {
  const known = new Set(faces.map((face) => face.family))
  const all = [...used]
  return [...doc.fonts].some((font) => {
    const family = bare(font.family)
    if (font.status !== "loaded" || known.has(family)) return false
    return all.some(
      (one) => one.families.split(",").map(bare).includes(family) && covers(font.unicodeRange, one.points),
    )
  })
}

export async function fontCss(faces: readonly Face[], files: Files): Promise<{ css: string; lost: boolean }> {
  let lost = false
  const all = await Promise.all(
    faces.map(async (face) => {
      for (const url of face.urls) {
        const data = await files.data(url)
        if (data && data !== BLANK) return `@font-face{${face.css}src:url("${data}")}`
      }
      if (face.urls.length > 0) lost = true
      return ""
    }),
  )
  return { css: all.join("\n"), lost }
}
