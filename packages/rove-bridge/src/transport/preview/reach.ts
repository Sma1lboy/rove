import { hostname } from "node:os"
import { isOwnName, isPrivateV4 } from "@sma1lboy/rove-core/lib/pure/preview/lan-address.ts"
import { NotOnLan, isOwnIp, lanIps, ownIps } from "@sma1lboy/rove-core/machines/ports/lan-lookup.ts"
import { isConnectionRefused } from "../local-proxy-paths.ts"
import { BridgeError } from "../protocol.ts"
import type { FarPorts } from "./far-ports.ts"
import { hostAt, isFar, spotAt, tlsOf } from "./place.ts"

export class Reach {
  constructor(
    private readonly isRoves: (port: number) => boolean,
    private readonly far?: FarPorts,
  ) {}

  blocks(place: number): boolean {
    const { host, port, machine } = spotAt(place)
    if (!this.isRoves(port)) return false
    return host === "localhost" ? machine === 0 : isOwnIp(host) || isOwnName(host, hostname())
  }

  async check(place: number): Promise<void> {
    if (this.blocks(place)) throw this.refusal(place)
    if (!isFar(place)) await this.originsOf(place)
  }

  async fetch(place: number, path: string, init: RequestInit): Promise<Response> {
    if (this.far && isFar(place)) return this.far.fetch(place, path, init)
    const [first = "", ...others] = await this.originsOf(place)
    const ask = (origin: string) => fetch(`${origin}${path}`, { ...init, ...tlsOf(place) })
    let answer = ask(first)
    for (const origin of others)
      answer = answer.catch((err) => {
        if (!isConnectionRefused(err)) throw err
        return ask(origin)
      })
    return answer
  }

  async socketUrls(place: number, path: string): Promise<readonly string[]> {
    if (this.far?.down(place)) return []
    if (this.far && isFar(place)) return this.far.socketUrls(place, path)
    return (await this.originsOf(place)).map((origin) => `${origin.replace("http", "ws")}${path}`)
  }

  lost(place: number): void {
    if (isFar(place)) void this.far?.look(place)
  }

  private refusal(place: number): BridgeError {
    return new BridgeError("PORT_BLOCKED", `${hostAt(place)} belongs to Rove and cannot be proxied`)
  }

  private async originsOf(place: number): Promise<string[]> {
    const { host, port, tls } = spotAt(place)
    const ips =
      host === "localhost"
        ? ["127.0.0.1", "[::1]"]
        : await lanIps(host).catch((err: unknown) => {
            throw err instanceof NotOnLan ? new BridgeError("ADDRESS_UNKNOWN", err.message) : err
          })
    if (this.blocks(place) || (this.isRoves(port) && ips.some(isOwnIp))) throw this.refusal(place)
    const leadsHere = host !== "localhost" && !isPrivateV4(host) && ips.some(isOwnIp)
    const dialed = leadsHere ? [...new Set([...ips, ...ownIps()])] : ips
    return dialed.map((ip) => `${tls ? "https" : "http"}://${ip}:${port}`)
  }
}
