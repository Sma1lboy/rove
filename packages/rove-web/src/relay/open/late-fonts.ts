import { BLANK_SYMBOLS } from "./blank-symbols.ts"
import type { LateUrls } from "./files.ts"

const FACE = /@font-face\s*\{[^}]*\}/g
const FILE = /url\(\s*["']?(\/(?:relay-client\/)?assets\/[^"')]+)["']?\s*\)/
const SOURCE = /url\([^)]*\)(?:\s*format\([^)]*\))?/
const SMALL = 200 * 1024
const NOT_HERE = 'local("rove font not here yet")'
const BLANK = `url("data:font/woff2;base64,${BLANK_SYMBOLS}")`

export interface Face {
  readonly path: string
  readonly rule: string
  readonly symbols: boolean
}

export function splitFaces(css: string): { readonly rest: string; readonly faces: readonly Face[] } {
  const faces: Face[] = []
  const rest = css.replace(FACE, (rule) => {
    const path = FILE.exec(rule)?.[1]
    if (!path) return rule
    faces.push({ path, rule, symbols: /font-family:\s*["']?Rove Nerd Symbols/.test(rule) })
    return ""
  })
  return { rest, faces }
}

export const faceRule = (face: Face, url?: string): string =>
  face.rule.replace(SOURCE, () => (url ? `url("${url}")` : face.symbols ? BLANK : NOT_HERE))

const WEIGHTS: Readonly<Record<string, string>> = { normal: "400", bold: "700" }
export function faceKey(family: string, weight: string, style: string, range: string): string {
  const spans = (range || "U+0-10FFFF")
    .split(",")
    .map((span) => {
      const [from = "", to = from] = span.trim().replace(/^u\+/i, "").split("-")
      const at = (text: string, wild: string) => Number.parseInt(text.replaceAll("?", wild), 16)
      return `${at(from, "0")}-${at(to, "f")}`
    })
    .join()
  return [
    family.replace(/["']/g, "").toLowerCase(),
    WEIGHTS[weight] ?? (weight || "400"),
    style || "normal",
    spans,
  ].join("|")
}

export async function lateFonts(
  faces: readonly Face[],
  urls: LateUrls,
  has: (path: string) => Promise<boolean>,
  sizeOf: (path: string) => number,
): Promise<void> {
  const now = await Promise.all(
    faces.map(async ({ path }) =>
      sizeOf(path) < SMALL && (await has(path)) ? urls.url(path).catch(() => undefined) : undefined,
    ),
  )
  const style = document.createElement("style")
  style.textContent = faces.map((face, i) => faceRule(face, now[i])).join("\n")
  document.head.append(style)
  const sheet = style.sheet
  if (!sheet) return
  const inPlace = new Set(faces.flatMap((_, i) => (now[i] ? [i] : [])))
  const byKey = new Map(
    Array.from(sheet.cssRules, (rule, i) => {
      const text = (name: string) => (rule as CSSFontFaceRule).style.getPropertyValue(name).trim()
      return [faceKey(text("font-family"), text("font-weight"), text("font-style"), text("unicode-range")), i] as const
    }),
  )
  const indexOf = (font: FontFace) => byKey.get(faceKey(font.family, font.weight, font.style, font.unicodeRange))
  const arrived = async (i: number): Promise<void> => {
    await Promise.allSettled([...document.fonts].filter((font) => indexOf(font) === i).map((font) => font.load()))
    document.fonts.dispatchEvent(new Event("loadingdone"))
  }
  const bringing = new Map<number, Promise<void>>()
  const bring = (i: number): Promise<void> => {
    const already = bringing.get(i)
    if (already) return already
    const face = faces[i] as Face
    const coming = urls.url(face.path).then(
      (url) => {
        inPlace.add(i)
        sheet.deleteRule(i)
        sheet.insertRule(faceRule(face, url), i)
        return arrived(i)
      },
      () => void bringing.delete(i),
    )
    bringing.set(i, coming)
    return coming
  }
  const wanted = (): Promise<void>[] =>
    [...document.fonts].flatMap((font) => {
      const i = indexOf(font)
      if (i === undefined || inPlace.has(i)) return []
      return font.status === (faces[i]?.symbols ? "loaded" : "error") ? [bring(i)] : []
    })
  const look = () => {
    wanted()
    for (const font of document.fonts) if (font.status === "loading") font.loaded.then(wanted, wanted)
  }
  for (const event of ["loading", "loadingdone", "loadingerror"]) document.fonts.addEventListener(event, look)
  const load = document.fonts.load.bind(document.fonts)
  document.fonts.load = async (font, text) => {
    await load(font, text).catch(() => {})
    await Promise.all(wanted())
    return load(font, text)
  }
}
