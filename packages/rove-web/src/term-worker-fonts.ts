import type { BrowserTerminal, TerminalFontFace } from "@gespenst/core"
import { NERD_SYMBOLS_FAMILY } from "./term-look.ts"

const CSS_URL = /url\(\s*(?:"([^"]+)"|'([^']+)'|([^)\s]+))\s*\)/g

function unquote(value: string): string {
  const trimmed = value.trim()
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1).trim()
  }
  return trimmed
}

export function parseFamilyNames(familyStack: string): Set<string> {
  const out = new Set<string>()
  for (const part of familyStack.split(",")) {
    const clean = unquote(part).toLowerCase()
    if (clean) out.add(clean)
  }
  out.add(NERD_SYMBOLS_FAMILY.toLowerCase())
  return out
}

export function absolutizeCssUrls(src: string, baseHref: string): string {
  return src.replace(CSS_URL, (_match, d?: string, s?: string, bare?: string) => {
    const raw = d ?? s ?? bare ?? ""
    if (!raw || raw.startsWith("data:") || raw.startsWith("blob:")) return `url("${raw}")`
    try {
      return `url("${new URL(raw, baseHref).href}")`
    } catch {
      return `url("${raw}")`
    }
  })
}

export interface FontFaceRuleLike {
  readonly family: string
  readonly src: string
  readonly weight?: string
  readonly style?: string
  readonly unicodeRange?: string
  readonly baseHref: string
}

function readDocumentFontRules(baseHref: string): FontFaceRuleLike[] {
  const out: FontFaceRuleLike[] = []
  if (typeof document === "undefined") return out
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList
    try {
      rules = sheet.cssRules
    } catch {
      continue
    }
    const href = sheet.href || baseHref
    for (const rule of Array.from(rules)) {
      if (!(rule instanceof CSSFontFaceRule)) continue
      const family = unquote(rule.style.getPropertyValue("font-family"))
      const src = rule.style.getPropertyValue("src").trim()
      if (!family || !src) continue
      out.push({
        family,
        src,
        weight: rule.style.getPropertyValue("font-weight").trim() || undefined,
        style: rule.style.getPropertyValue("font-style").trim() || undefined,
        unicodeRange: rule.style.getPropertyValue("unicode-range").trim() || undefined,
        baseHref: href,
      })
    }
  }
  return out
}

export function collectWorkerFontFaces(
  familyStack: string,
  rules?: readonly FontFaceRuleLike[],
  baseHref = typeof window !== "undefined" ? window.location.href : "http://localhost/",
): TerminalFontFace[] {
  const wanted = parseFamilyNames(familyStack)
  const sourceRules = rules ?? readDocumentFontRules(baseHref)
  const faces: TerminalFontFace[] = []
  for (const rule of sourceRules) {
    if (!wanted.has(rule.family.toLowerCase())) continue
    const descriptors: FontFaceDescriptors = {}
    if (rule.weight) descriptors.weight = rule.weight
    if (rule.style) descriptors.style = rule.style
    if (rule.unicodeRange) descriptors.unicodeRange = rule.unicodeRange
    faces.push({
      family: rule.family,
      source: absolutizeCssUrls(rule.src, rule.baseHref),
      ...(Object.keys(descriptors).length > 0 ? { descriptors } : {}),
    })
  }
  return faces
}

function faceKey(face: TerminalFontFace): string {
  const d = face.descriptors
  return `${face.family}|${typeof face.source === "string" ? face.source : "buf"}|${d?.weight ?? ""}|${d?.style ?? ""}|${d?.unicodeRange ?? ""}`
}

export async function syncWorkerFonts(
  gterm: BrowserTerminal,
  familyStack: string,
  loaded: Set<string>,
): Promise<boolean> {
  const faces = collectWorkerFontFaces(familyStack)
  const pending: Promise<void>[] = []
  for (const face of faces) {
    const key = faceKey(face)
    if (loaded.has(key)) continue
    loaded.add(key)
    pending.push(
      gterm.loadFont(face).catch(() => {
        loaded.delete(key)
      }),
    )
  }
  if (pending.length === 0) return false
  await Promise.allSettled(pending)
  return true
}
