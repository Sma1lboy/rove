export const PROXY_PATH_PREFIX = "/__port/"
const GRANT_PATTERN = /^[A-Za-z0-9_-]{16,64}$/

function isLoopbackRedirectHost(hostname: string, port: number): boolean {
  const lower = hostname.toLowerCase()
  const loop = lower === "localhost" || lower === "127.0.0.1" || lower === "[::1]" || lower.endsWith(".localhost")
  return loop && port > 0
}

export function rewriteLocation(location: string, prefix: string, port: number): string {
  if (prefix && (location.startsWith(`${prefix}/`) || location === prefix)) return location
  if (location.startsWith("/") && !location.startsWith("//")) return `${prefix}${location}`
  try {
    const parsed = new URL(location)
    const parsedPort = Number(parsed.port || (parsed.protocol === "https:" ? 443 : 80))
    if (parsed.protocol === "http:" && isLoopbackRedirectHost(parsed.hostname, parsedPort) && parsedPort === port) {
      return `${prefix}${parsed.pathname}${parsed.search}${parsed.hash}`
    }
  } catch {
    return location
  }
  return location
}

export function rewriteReferer(referer: string, prefix: string, port: number): string | null {
  try {
    const parsed = new URL(referer)
    let path = parsed.pathname || "/"
    if (path === prefix) path = "/"
    else if (path.startsWith(`${prefix}/`)) path = path.slice(prefix.length) || "/"
    else return null
    return `http://localhost:${port}${path}${parsed.search}`
  } catch {
    return null
  }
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
