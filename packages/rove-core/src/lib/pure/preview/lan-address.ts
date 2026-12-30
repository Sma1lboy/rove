export interface Site {
  readonly host: string
  readonly port: number
  readonly tls: boolean
}

const LOOPBACK_V4 = /^127(\.\d{1,3}){3}$/
const PRIVATE_V4 = /^(10\.\d{1,3}|172\.(1[6-9]|2\d|3[01])|192\.168)\.\d{1,3}\.\d{1,3}$/
const NAME = /^(?=.{1,253}$)[a-z0-9_]([a-z0-9_-]*[a-z0-9_])?(\.[a-z0-9_]([a-z0-9_-]*[a-z0-9_])?)*$/

export const isLoopbackV4 = (ip: string): boolean => LOOPBACK_V4.test(ip)

export const isPrivateV4 = (ip: string): boolean => PRIVATE_V4.test(ip)

export const isOwnName = (host: string, own = ""): boolean => {
  const name = own.toLowerCase()
  return NAME.test(host) && /[a-z]/.test(host) && (host === name || host === name.split(".")[0])
}

export const isLanHost = (host: string, own?: string): boolean =>
  isPrivateV4(host) || (host.endsWith(".local") && NAME.test(host)) || isOwnName(host, own)

const isLoopbackHost = (host: string): boolean =>
  host === "localhost" || host.endsWith(".localhost") || host === "[::1]" || isLoopbackV4(host)

export function siteOf(url: string, own?: string): Site | null {
  const at = URL.canParse(url) ? new URL(url) : null
  if (at?.protocol !== "http:" && at?.protocol !== "https:") return null
  const tls = at.protocol === "https:"
  const port = Number(at.port || (tls ? 443 : 80))
  if (port === 0) return null
  if (isLoopbackHost(at.hostname)) return { host: "localhost", port, tls }
  return isLanHost(at.hostname, tls ? undefined : own) ? { host: at.hostname, port, tls } : null
}

export const hostOf = ({ host, port, tls }: Site): string => (port === (tls ? 443 : 80) ? host : `${host}:${port}`)

export const originOf = (site: Site): string => `${site.tls ? "https" : "http"}://${hostOf(site)}`
