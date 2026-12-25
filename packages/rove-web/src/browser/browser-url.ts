export type Frameable = "yes" | "self" | "unreachable" | "remote" | "proxy"

const FILE = "file:"

export const fileAddress = (path: string): string => `${FILE}${path}`

export const filePath = (url: string): string | null => (url.startsWith(FILE) ? url.slice(FILE.length) : null)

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
  return isLoopbackHost(parsed.hostname) ? parsed.href : null
}

const BARE_LOOPBACK = /^(localhost|127(\.\d{1,3}){3}|\[::1\])(:\d+)?([/?#]|$)/i
const SCHEME = /^[a-z][a-z0-9+.-]*:(?!\d+([/?#]|$))/i

export function normalizeUrl(input: string): string | null {
  const text = input.trim()
  if (!text || /\s/.test(text)) return null
  if (SCHEME.test(text) && !/^https?:\/\//i.test(text)) return null
  const withScheme = /^https?:\/\//i.test(text)
    ? text
    : BARE_LOOPBACK.test(text)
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

export function loopbackPort(url: string): number | null {
  try {
    const parsed = new URL(url)
    if (!isLoopbackHost(parsed.hostname)) return null
    const port = Number(parsed.port || (parsed.protocol === "https:" ? 443 : 80))
    return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : null
  } catch {
    return null
  }
}

export function canFrame(
  url: string,
  page: Pick<Location, "origin" | "hostname">,
  local: boolean = isLoopbackHost(page.hostname),
  native = false,
  canProxy = false,
): Frameable {
  const target = new URL(url)
  if (target.origin === page.origin) return "self"
  if (native) return "yes"
  if (isLoopbackHost(target.hostname)) {
    if (local) return "yes"
    return canProxy && target.protocol === "http:" ? "proxy" : "remote"
  }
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
