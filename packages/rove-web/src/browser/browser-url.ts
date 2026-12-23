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

export function normalizePath(input: string, root: string | undefined): string | "outside" | null {
  const text = input.trim().replace(/^file:\/\//i, "")
  let rel: string
  if (text.startsWith("./")) rel = text.slice(2)
  else if (text.startsWith("/")) {
    const base = root?.replace(/\/$/, "")
    if (!base || !text.startsWith(`${base}/`)) return "outside"
    rel = text.slice(base.length + 1)
  } else return null
  return rel && !rel.split("/").includes("..") ? fileAddress(rel) : "outside"
}

export function isLoopbackHost(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname === "[::1]" ||
    /^127(\.\d{1,3}){3}$/.test(hostname)
  )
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
