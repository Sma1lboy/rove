import { type Site, originOf, siteOf } from "@sma1lboy/rove-core/lib/pure/preview/lan-address.ts"

export const PROXY_PATH_PREFIX = "/__port/"
const GRANT_PATTERN = /^[A-Za-z0-9_-]{16,64}$/

export function rewriteLocation(location: string, prefix: string, site: Site): string {
  if (prefix && (location.startsWith(`${prefix}/`) || location === prefix)) return location
  if (location.startsWith("/") && !location.startsWith("//")) return `${prefix}${location}`
  const to = URL.parse(location.startsWith("//") ? `${site.tls ? "https:" : "http:"}${location}` : location)
  const at = to && siteOf(to.href, site.host)
  if (!to || at?.host !== site.host || at.port !== site.port || at.tls !== site.tls) return location
  return `${prefix}${to.pathname}${to.search}${to.hash}`
}

export function rewriteReferer(referer: string, prefix: string, site: Site): string | null {
  const from = URL.parse(referer)
  if (!from) return null
  let path = from.pathname || "/"
  if (path === prefix) path = "/"
  else if (path.startsWith(`${prefix}/`)) path = path.slice(prefix.length) || "/"
  else return null
  return `${originOf(site)}${path}${from.search}`
}

export function isConnectionRefused(err: unknown): boolean {
  if (!err || typeof err !== "object") return false
  const code = "code" in err ? String(err.code) : ""
  const msg = "message" in err ? String(err.message) : ""
  return code === "ConnectionRefused" || code === "ECONNREFUSED" || /ECONNREFUSED|Unable to connect/i.test(msg)
}

export function parseProxyPath(pathname: string): { grant: string; rest: string } | null {
  if (!pathname.startsWith(PROXY_PATH_PREFIX)) return null
  const after = pathname.slice(PROXY_PATH_PREFIX.length)
  const slash = after.indexOf("/")
  const grant = slash === -1 ? after : after.slice(0, slash)
  if (!GRANT_PATTERN.test(grant)) return null
  const rest = slash === -1 ? "/" : after.slice(slash) || "/"
  return { grant, rest }
}
