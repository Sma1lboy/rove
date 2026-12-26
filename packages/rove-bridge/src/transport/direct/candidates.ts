import { networkInterfaces } from "node:os"

const HOST_TYPE = 126 * 2 ** 24
const TUNNEL_NIC = /^(?:utun|tun|tap|wg|zt|feth|tailscale|ppp|ipsec|nordlynx)/i
const TAILSCALE_V4 = /^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./
const TAILSCALE_V6 = /^fd7a:115c:a1e0:/i
const CANDIDATE = /^(a=candidate:\S+ (\d+) \S+ )\d+( (\S+) .*)$/gm

function tunnelAddresses(): Set<string> {
  const found = new Set<string>()
  for (const [nic, addresses] of Object.entries(networkInterfaces()))
    if (TUNNEL_NIC.test(nic)) for (const { address } of addresses ?? []) found.add(address)
  return found
}

export function lanFirst(sdp: string, tunnels: ReadonlySet<string> = tunnelAddresses()): string {
  let nth = 0
  return sdp.replace(CANDIDATE, (_line, head: string, component: string, tail: string, address: string) => {
    const tunnel = tunnels.has(address) || TAILSCALE_V4.test(address) || TAILSCALE_V6.test(address)
    const preference = (tunnel ? 1000 : 60_000) - nth++
    return `${head}${HOST_TYPE + preference * 256 + 256 - Number(component)}${tail}`
  })
}

export const withoutNames = (sdp: string): string => sdp.replace(/^a=candidate:.*\.local .*\r?\n/gm, "")
