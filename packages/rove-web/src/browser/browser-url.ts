import { siteOf } from "@sma1lboy/rove-core/lib/pure/preview/lan-address.ts"
import { artifactKind } from "../artifacts/artifact.ts"

export type Frameable = "yes" | "self" | "unreachable" | "remote" | "proxy"

const FILE = "file:"

export const fileAddress = (path: string): string => `${FILE}${path}`

export const filePath = (url: string): string | null => (url.startsWith(FILE) ? url.slice(FILE.length) : null)

const CODE = "code:"

export const sourceAddress = (path: string): string => `${CODE}${path}`

export const sourceOf = (url: string): string | null => (url.startsWith(CODE) ? url.slice(CODE.length) : null)

export const isWebPage = (path: string): boolean => artifactKind(path) === "html"

const DOC = "doc:"

export const docAddress = (name: string): string => `${DOC}${name}`

export const docOf = (url: string): string | null => (url.startsWith(DOC) ? url.slice(DOC.length) : null)

export function fileShown(path: string, root: string | undefined): string {
  return root && !path.startsWith("/") ? `${root.replace(/\/$/, "")}/${path}` : path
}

export function elidePath(path: string, fits: (text: string) => boolean): string {
  if (fits(path)) return path
  const parts = path.split("/")
  for (let i = 1; i < parts.length - 1; i++) {
    const tail = `…/${parts.slice(i).join("/")}`
    if (fits(tail)) return tail
  }
  return parts.length > 1 ? `…/${parts.at(-1)}` : path
}

let pen: CanvasRenderingContext2D | null | undefined

export function elideToBar(el: HTMLInputElement, text: string, width: number): string {
  pen ??= document.createElement("canvas").getContext("2d")
  const measure = pen
  const style = getComputedStyle(el)
  const room = width - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight)
  if (!measure || !(room > 0)) return text
  measure.font = style.font
  return elidePath(text, (s) => measure.measureText(s).width <= room)
}

function tidyPath(path: string): string {
  const parts: string[] = []
  for (const part of path.split("/")) {
    if (part === "..") parts.pop()
    else if (part && part !== ".") parts.push(part)
  }
  return `/${parts.join("/")}`
}

export function pathFrom(path: string, root: string | undefined): string {
  const base = root?.replace(/\/$/, "")
  return base && path.startsWith(`${base}/`) ? path.slice(base.length + 1) : path
}

export const atRest = (address: string, path: string | null, root: string | undefined): string =>
  path === null ? address.replace(/^https?:\/\//, "").replace(/^([^/]+)\/$/, "$1") : pathFrom(address, root)

export function normalizePath(input: string, root: string | undefined): string | null {
  const text = input.trim().replace(/^file:\/\//i, "")
  if (!/^\.{0,2}\/(?!\/)/.test(text)) return null
  if (!text.startsWith("/") && !root)
    return text.startsWith("./") && text.length > 2 ? fileAddress(text.slice(2)) : null
  const full = tidyPath(text.startsWith("/") ? text : `${root}/${text}`)
  return full === "/" ? null : fileAddress(pathFrom(full, root))
}

export function isLoopbackHost(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname === "[::1]" ||
    /^127(\.\d{1,3}){3}$/.test(hostname)
  )
}

const EVERY_ADDRESS = new Set(["0.0.0.0", "[::]"])

export function localAddress(url: string): string | null {
  if (!URL.canParse(url)) return null
  const parsed = new URL(url)
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null
  if (EVERY_ADDRESS.has(parsed.hostname)) parsed.hostname = "localhost"
  return siteOf(parsed.href) ? parsed.href : null
}

const NOT_ONE_ADDRESS = /[\s<>{}|\\^`"…]|\.{3}$|^https?:\/\/[^/?#]*[$*]|^[\d.]+\/\d+$/i
const PORT_OR_PATH = /^[^/?#@]+(?::\d+(?=$|[/?#])|[/?#])/

export function codeAddress(text: string): string | null {
  if (NOT_ONE_ADDRESS.test(text)) return null
  if (/^https?:\/\//i.test(text)) return URL.canParse(text) ? text : null
  return PORT_OR_PATH.test(text) ? localAddress(`http://${text}`) : null
}

const SCHEME = /^[a-z][a-z0-9+.-]*:(?!\d+([/?#]|$))/i

export function normalizeUrl(input: string, own?: string): string | null {
  const text = input.trim()
  if (!text || /\s/.test(text)) return null
  if (SCHEME.test(text) && !/^https?:\/\//i.test(text)) return null
  const withScheme = /^https?:\/\//i.test(text)
    ? text
    : siteOf(`http://${text}`, own)
      ? `http://${text}`
      : `https://${text.replace(/^\/\//, "")}`
  try {
    const url = new URL(withScheme)
    if (url.hostname === "[::1]") url.hostname = "localhost"
    return url.hostname ? url.href : null
  } catch {
    return null
  }
}

export interface Proxies {
  readonly ports?: boolean
  readonly lan?: boolean
  readonly own?: string
  readonly direct?: boolean
}

const LOOPBACK_SITES = new Set(["localhost", "127.0.0.1", "[::1]"])

export function canFrame(
  url: string,
  page: Pick<Location, "origin" | "hostname">,
  local: boolean = isLoopbackHost(page.hostname),
  native = false,
  proxies: Proxies = {},
): Frameable {
  const target = new URL(url)
  if (target.origin === page.origin) return "self"
  if (native) return "yes"
  const site = siteOf(url, proxies.own)
  const plain = site?.host === "localhost" && !site.tls
  const keepsSignIn = target.hostname === page.hostname || !LOOPBACK_SITES.has(page.hostname)
  if (plain && local && (keepsSignIn || !proxies.ports || proxies.direct)) return "yes"
  if (site && (plain ? proxies.ports : proxies.lan)) return "proxy"
  if (site?.host === "localhost") return local ? "yes" : "remote"
  return target.protocol === "https:" ? "yes" : "unreachable"
}

export interface FrameProbe {
  readonly reachable: boolean
  readonly frameable: boolean
  readonly reason?: string
}

export function frameNote(
  url: string,
  verdict: Frameable,
  probe: FrameProbe | null,
): { key: "noFrame" | "self" | "remote" | "refuses" | "unreachable"; host: string } | null {
  const host = new URL(url).host
  if (verdict === "self") return { key: "self", host }
  if (verdict === "remote") return { key: "remote", host }
  if (verdict === "unreachable") return { key: "noFrame", host }
  if (probe && !probe.reachable) return { key: "unreachable", host }
  if (probe && !probe.frameable) return { key: "refuses", host }
  return null
}
