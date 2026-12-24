import { type Place, isPlace } from "../lib/kept/scroll-hold.ts"
import { textOf } from "./artifact.ts"

export interface FileReply {
  readonly size: number
  readonly version?: string
  readonly base64: string
  readonly outside?: true
}

export interface PageBundle {
  readonly html: string
  readonly notLoaded: readonly string[]
  readonly bytes: number
  readonly reads: number
}

export const MAX_PAGE_FILES = 60
export const MAX_PAGE_BYTES = 20 * 1024 * 1024
const MAX_CSS_DEPTH = 4

const TYPES: Readonly<Record<string, string>> = {
  css: "text/css",
  js: "text/javascript",
  mjs: "text/javascript",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
}

const CSS_REF = /\/\*[\s\S]*?(?:\*\/|$)|(url\(\s{0,9}|@import\s{1,9}(?=["']))(?:"([^"\n]*)"|'([^'\n]*)'|([^\s"'()]+))/gi
const MODULE_REF = /\b(?:from|import)\s{0,9}(?:\(\s{0,9})?["']([^"'\s]{1,200})["']/g

export function resolveRef(fromPath: string, src: string): string | null {
  const ref = src.trim()
  if (!ref || /^[a-z][a-z0-9+.-]*:/i.test(ref) || ref.startsWith("/") || ref.startsWith("\\")) return null
  let rel: string
  try {
    rel = decodeURIComponent(ref.replace(/[?#].*$/, ""))
  } catch {
    return null
  }
  const parts = fromPath.split("/").slice(0, -1)
  for (const seg of rel.split("/")) {
    if (seg === "" || seg === ".") continue
    if (seg !== "..") parts.push(seg)
    else if (parts.pop() === undefined) return null
  }
  return parts.join("/")
}

export const typeOf = (rel: string): string | undefined => TYPES[rel.slice(rel.lastIndexOf(".") + 1).toLowerCase()]

function base64Of(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ""
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

async function replaceRefs(css: string, load: (ref: string) => Promise<string | null>): Promise<string> {
  const refs = [...css.matchAll(CSS_REF)]
  const parts = await Promise.all(
    refs.map(async (m) => {
      const url = m[1] ? await load(m[2] ?? m[3] ?? m[4] ?? "") : null
      return url ? `${m[1]}"${url}"` : m[0]
    }),
  )
  let i = 0
  return css.replace(CSS_REF, () => parts[i++] ?? "")
}

export async function bundlePage(
  source: string,
  path: string,
  read: (rel: string) => Promise<FileReply | null>,
): Promise<PageBundle> {
  const notLoaded = new Set<string>()
  const files = new Map<string, Promise<FileReply | null>>()
  let bytes = source.length

  const file = (rel: string): Promise<FileReply | null> => {
    const known = files.get(rel)
    if (known) return known
    if (files.size >= MAX_PAGE_FILES) return Promise.resolve(null)
    const reading = read(rel).then((reply) => {
      if (!reply || (reply.outside && !path.startsWith("/")) || bytes + reply.size > MAX_PAGE_BYTES) return null
      bytes += reply.size
      return reply
    })
    files.set(rel, reading)
    return reading
  }

  const noteModules = (code: string): void => {
    for (const m of code.matchAll(MODULE_REF)) if (m[1] && !/^(data|blob):/.test(m[1])) notLoaded.add(m[1])
  }

  const css = (text: string, from: string, depth: number): Promise<string> =>
    replaceRefs(text, (ref) => load(ref, from, depth + 1))

  const find = async (ref: string, from: string, depth: number) => {
    if (!ref || /^(data:|blob:|#)/i.test(ref.trim())) return null
    const rel = resolveRef(from, ref)
    const type = rel === null ? undefined : typeOf(rel)
    const reply = rel !== null && type && depth <= MAX_CSS_DEPTH ? await file(rel) : null
    if (reply && rel !== null) return { rel, type, base64: reply.base64 }
    notLoaded.add(ref.trim())
    return null
  }

  const load = async (ref: string, from: string, depth: number): Promise<string | null> => {
    const found = await find(ref, from, depth)
    if (!found) return null
    const body = found.type === "text/css" ? base64Of(await css(textOf(found.base64), found.rel, depth)) : found.base64
    return `data:${found.type};base64,${body}`
  }

  const page = new DOMParser().parseFromString(source, "text/html")
  const each = (selector: string, change: (el: Element) => Promise<void>) =>
    [...page.querySelectorAll(selector)].map(change)
  const inline = async (el: Element, name: string): Promise<string | null> => {
    const url = await load(el.getAttribute(name) ?? "", path, 0)
    if (url) el.setAttribute(name, url)
    return url
  }

  await Promise.all([
    ...each("style", async (el) => {
      el.textContent = await css(el.textContent ?? "", path, 0)
    }),
    ...each("link", async (el) => {
      const rel = (el.getAttribute("rel") ?? "").toLowerCase().split(/\s+/)
      const wanted = rel.includes("stylesheet") && !rel.includes("alternate")
      const found = wanted ? await find(el.getAttribute("href") ?? "", path, 0) : null
      if (found?.type !== "text/css") return el.remove()
      const style = page.createElement("style")
      style.media = el.getAttribute("media") ?? ""
      style.textContent = (await css(textOf(found.base64), found.rel, 0)).replace(/<\/(?=style)/gi, "<\\/")
      el.replaceWith(style)
    }),
    ...each("img[src]", async (el) => {
      if (await inline(el, "src")) el.removeAttribute("srcset")
    }),
    ...each("image", async (el) => {
      await inline(el, el.hasAttribute("href") ? "href" : "xlink:href")
    }),
    ...each("iframe[src]", async (el) => {
      await find(el.getAttribute("src") ?? "", path, 0)
    }),
    ...each("script", async (el) => {
      const name = ["src", "href", "xlink:href"].find((attribute) => el.hasAttribute(attribute))
      const ref = name ? (el.getAttribute(name) ?? "") : ""
      const found = name ? await find(ref, path, 0) : null
      if (name && found) el.setAttribute(name, `data:${found.type};base64,${found.base64}`)
      if (el.getAttribute("type") !== "module") return
      noteModules(found ? textOf(found.base64) : (el.textContent ?? ""))
    }),
  ])
  return {
    html: `<!doctype html>${page.documentElement.outerHTML}`,
    notLoaded: [...notLoaded].filter((ref) => !/\.eot([?#]|$)/i.test(ref)),
    bytes,
    reads: files.size + 1,
  }
}

export const svgIsLive = (source: string): boolean =>
  /<script\b|<title\b|<foreignObject\b|:hover\b|\son[a-z]+\s*=/i.test(source)

export function svgPage(source: string): string {
  const svg = source.replace(/<\?xml[\s\S]*?\?>/gi, "").replace(/<!doctype[^>[]*(?:\[[\s\S]*?\])?[^>]*>/i, "")
  return `<!doctype html><style>body{margin:12px}body>svg[viewBox]{max-width:100%;height:auto}</style>${svg}`
}

export interface PageSaid {
  readonly ready: boolean
  readonly shown: boolean
  readonly refused: boolean
  readonly place: Place | null
  readonly blocked: string | null
}

export function pageSaid(data: unknown, origin: string): PageSaid | null {
  if (typeof data !== "object" || data === null) return null
  const msg = data as Record<string, unknown>
  if (msg.rove !== "page") return null
  const place = msg.place ?? { "": [msg.scroll, 0] }
  const blocked = typeof msg.blocked === "string" && /^(https?|wss?):/.test(msg.blocked) ? msg.blocked : null
  return {
    ready: msg.ready === true,
    shown: msg.shown === true,
    refused: msg.refused === true,
    place: isPlace(place) ? place : null,
    blocked: blocked && (blocked.startsWith(`${origin}/`) ? blocked.slice(origin.length + 1) : blocked).slice(0, 200),
  }
}

export const NAMES_SHOWN = 3
const plain = (ref: string): string => ref.replace(/^\.\//, "")

export function notLoadedNames(...lists: readonly (readonly string[])[]): readonly string[] {
  return [...new Set(lists.flat().map(plain))].filter(Boolean)
}
