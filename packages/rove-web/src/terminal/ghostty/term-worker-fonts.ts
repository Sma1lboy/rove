import type { FontFacePayload, GhosttyTerminal } from "../../ghostty/terminal.ts"
import { NERD_SYMBOLS_FAMILY, TERMINAL_SYMBOLS_FAMILY } from "../term-look.ts"

const SYMBOL_FAMILIES = new Set([NERD_SYMBOLS_FAMILY.toLowerCase(), TERMINAL_SYMBOLS_FAMILY.toLowerCase()])

const CSS_URL = /url\(\s*(?:"([^"]+)"|'([^']+)'|([^)\s]+))\s*\)/g
const WOFF2_URL = /url\(\s*(?:"([^"]+\.woff2[^"]*)"|'([^']+\.woff2[^']*)'|([^)\s]+\.woff2[^)\s]*))\s*\)/i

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
  for (const family of SYMBOL_FAMILIES) out.add(family)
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

export function primaryFontUrl(src: string, baseHref: string): string | null {
  const woff2 = WOFF2_URL.exec(src)
  const preferred = woff2?.[1] ?? woff2?.[2] ?? woff2?.[3]
  if (preferred) {
    try {
      return new URL(preferred, baseHref).href
    } catch {
      return null
    }
  }
  CSS_URL.lastIndex = 0
  const any = CSS_URL.exec(src)
  const raw = any?.[1] ?? any?.[2] ?? any?.[3]
  if (!raw) return null
  try {
    return new URL(raw, baseHref).href
  } catch {
    return null
  }
}

const LATIN_A = 0x41

export function isEssentialRange(family: string, unicodeRange?: string): boolean {
  if (SYMBOL_FAMILIES.has(family.toLowerCase())) return true
  if (!unicodeRange) return true
  return unicodeRange.split(",").some((part) => {
    const m = /U\+([0-9a-f?]+)(?:-([0-9a-f]+))?/i.exec(part)
    if (!m?.[1]) return false
    const lo = Number.parseInt(m[1].replaceAll("?", "0"), 16)
    const hi = Number.parseInt(m[2] ?? m[1].replaceAll("?", "f"), 16)
    return lo <= LATIN_A && LATIN_A <= hi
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

export interface ResolvedWorkerFont {
  readonly family: string
  readonly source: string
  readonly url: string | null
  readonly descriptors?: FontFaceDescriptors
}

export function collectWorkerFontFaces(
  familyStack: string,
  rules?: readonly FontFaceRuleLike[],
  baseHref = typeof window !== "undefined" ? window.location.href : "http://localhost/",
  activeWeight?: number,
): ResolvedWorkerFont[] {
  const wanted = parseFamilyNames(familyStack)
  const wantedWeights = new Set(["400", "700", "normal", "bold"])
  if (activeWeight) wantedWeights.add(String(activeWeight))
  const sourceRules = rules ?? readDocumentFontRules(baseHref)
  const faces: ResolvedWorkerFont[] = []
  for (const rule of sourceRules) {
    if (!wanted.has(rule.family.toLowerCase())) continue
    if (!isEssentialRange(rule.family, rule.unicodeRange)) continue
    if (
      !SYMBOL_FAMILIES.has(rule.family.toLowerCase()) &&
      rule.weight &&
      !wantedWeights.has(rule.weight.toLowerCase())
    ) {
      continue
    }
    const descriptors: FontFaceDescriptors = {}
    if (rule.weight) descriptors.weight = rule.weight
    if (rule.style) descriptors.style = rule.style
    if (rule.unicodeRange) descriptors.unicodeRange = rule.unicodeRange
    faces.push({
      family: rule.family,
      source: absolutizeCssUrls(rule.src, rule.baseHref),
      url: primaryFontUrl(rule.src, rule.baseHref),
      ...(Object.keys(descriptors).length > 0 ? { descriptors } : {}),
    })
  }
  return faces
}

const NERD_FAMILY_LOWER = NERD_SYMBOLS_FAMILY.toLowerCase()
const isDeferredFace = (face: ResolvedWorkerFont): boolean => face.family.toLowerCase() === NERD_FAMILY_LOWER

const fontBytesCache = new Map<string, Promise<ArrayBuffer>>()

function fetchFontBytes(url: string): Promise<ArrayBuffer> {
  let pending = fontBytesCache.get(url)
  if (!pending) {
    pending = fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`font fetch ${res.status}`)
        return res.arrayBuffer()
      })
      .catch((err) => {
        fontBytesCache.delete(url)
        throw err
      })
    fontBytesCache.set(url, pending)
  }
  return pending
}

export function preloadWorkerFonts(familyStack: string, activeWeight?: number): Promise<void> {
  const faces = collectWorkerFontFaces(familyStack, undefined, undefined, activeWeight)
  return Promise.allSettled(faces.filter((f) => f.url && !isDeferredFace(f)).map((f) => fetchFontBytes(f.url!))).then(
    () => undefined,
  )
}

function faceKey(face: ResolvedWorkerFont): string {
  const d = face.descriptors
  return `${face.family}|${face.url ?? face.source}|${d?.weight ?? ""}|${d?.style ?? ""}|${d?.unicodeRange ?? ""}`
}

async function loadFaceList(
  gterm: GhosttyTerminal,
  faces: readonly ResolvedWorkerFont[],
  loaded: Set<string>,
): Promise<boolean> {
  const pending: Promise<void>[] = []
  for (const face of faces) {
    const key = faceKey(face)
    if (loaded.has(key)) continue
    loaded.add(key)
    const loadOne = async () => {
      const payload: FontFacePayload = face.url
        ? {
            family: face.family,
            source: (await fetchFontBytes(face.url)).slice(0),
            ...(face.descriptors ? { descriptors: face.descriptors } : {}),
          }
        : {
            family: face.family,
            source: face.source,
            ...(face.descriptors ? { descriptors: face.descriptors } : {}),
          }
      await gterm.loadFont(payload)
    }
    pending.push(
      loadOne().catch(() => {
        loaded.delete(key)
      }),
    )
  }
  if (pending.length === 0) return false
  await Promise.allSettled(pending)
  return true
}

function scheduleBackground(fn: () => void): void {
  if (typeof requestIdleCallback === "function") requestIdleCallback(fn, { timeout: 1500 })
  else setTimeout(fn, 0)
}

export async function syncWorkerFonts(
  gterm: GhosttyTerminal,
  familyStack: string,
  loaded: Set<string>,
  activeWeight?: number,
  onDeferredLoaded?: () => void,
): Promise<boolean> {
  const faces = collectWorkerFontFaces(familyStack, undefined, undefined, activeWeight)
  const primary: ResolvedWorkerFont[] = []
  const deferred: ResolvedWorkerFont[] = []
  for (const face of faces) {
    if (isDeferredFace(face)) deferred.push(face)
    else primary.push(face)
  }
  if (deferred.length > 0) {
    const runDeferred = () => {
      void loadFaceList(gterm, deferred, loaded).then((changed) => {
        if (changed) onDeferredLoaded?.()
      })
    }
    if (deferred.every((face) => face.url && fontBytesCache.has(face.url))) runDeferred()
    else scheduleBackground(runDeferred)
  }
  return loadFaceList(gterm, primary, loaded)
}
