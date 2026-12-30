import { lookup } from "node:dns/promises"
import { hostname, networkInterfaces } from "node:os"
import { isLanHost, isLoopbackV4, isPrivateV4 } from "../../lib/pure/preview/lan-address.ts"

const KNOWN_MS = 30_000

export class NotOnLan extends Error {}

type Lookup = (host: string) => Promise<readonly string[]>
const byDns: Lookup = (host) =>
  lookup(host, { family: 4, all: true }).then(
    (found) => found.map((a) => a.address),
    () => [],
  )

const known = new Map<string, { readonly ips: Promise<string[]>; readonly until: number }>()

export function lanIps(host: string, ask: Lookup = byDns, own = hostname(), at = ""): Promise<string[]> {
  if (!isLanHost(host, own)) return Promise.reject(new NotOnLan(`${host} is not on this computer's network`))
  if (isPrivateV4(host)) return Promise.resolve([host])
  const key = `${at}\n${host}`
  const before = known.get(key)
  if (before && Date.now() < before.until) return before.ips
  const ips = ask(host).then((found) => {
    const allowed = [...found.filter(isPrivateV4), ...found.filter(isLoopbackV4)]
    if (allowed.length > 0) return allowed
    throw new NotOnLan(`${host} was not found on this computer's network`)
  })
  known.set(key, { ips, until: Date.now() + KNOWN_MS })
  ips.catch(() => known.delete(key))
  return ips
}

export const ownIps = (): string[] =>
  Object.values(networkInterfaces())
    .flat()
    .map((a) => a?.address ?? "")
    .filter((ip) => isPrivateV4(ip) || isLoopbackV4(ip))

export const isOwnIp = (ip: string): boolean =>
  isLoopbackV4(ip) ||
  Object.values(networkInterfaces())
    .flat()
    .some((a) => a?.address === ip)
