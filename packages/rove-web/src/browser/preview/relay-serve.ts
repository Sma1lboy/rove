import type { Site } from "@sma1lboy/rove-core/lib/pure/preview/lan-address.ts"
import type { BridgeClient } from "../../bridge.ts"
import type { RelayTransport } from "../../relay/relay-transport.ts"
import { type PathGrant, handleProxyWsOpen, handleSwProxyFetch, requestProxyGrant } from "../local-proxy-client.ts"
import type { PortHome } from "./port-home.ts"

const RENEW_MS = 10 * 60_000
const ROVES_OWN =
  /^(?:host|cookie|connection|upgrade|transfer-encoding|content-length|(?:cf|proxy|sec|x-forwarded)-.*)$/i

export function pathUnder(path: unknown): string | null {
  if (typeof path !== "string" || !path.startsWith("/")) return null
  const url = URL.parse(`http://localhost${path}`)
  return url?.host === "localhost" ? `${url.pathname}${url.search}` : null
}

const headersOf = (raw: unknown): Record<string, string> =>
  Object.fromEntries(
    Object.entries(raw && typeof raw === "object" ? raw : {}).filter(
      (pair): pair is [string, string] => typeof pair[1] === "string" && !ROVES_OWN.test(pair[0]),
    ),
  )

export interface ServedPreview {
  readonly port: MessagePort
  readonly stop: () => void
}

export function servePreview(
  client: BridgeClient,
  site: Site,
  transport: RelayTransport,
  home?: PortHome,
): ServedPreview {
  const running = new Set<MessagePort>()
  let over = false
  const { port1, port2 } = new MessageChannel()
  let askedAt = Date.now()
  const grantNow = async (): Promise<string> => {
    const refresh = Date.now() - askedAt > RENEW_MS
    if (refresh) askedAt = Date.now()
    return ((await requestProxyGrant(client, site, true, { refresh, home })) as PathGrant).grant
  }
  port1.onmessage = async ({ data, ports: [reply] }) => {
    if (!data || typeof data !== "object" || !reply) return
    const path = pathUnder(data.path)
    const grant = path && (await grantNow().catch(() => null))
    if (over) return reply.close()
    running.add(reply)
    if (!grant) {
      reply.postMessage({ type: "error", message: "Rove is not connected" })
      reply.close()
    } else if (data.type === "fetch")
      await handleSwProxyFetch(
        { ...data, path: `/__port/${grant}${path}`, headers: headersOf(data.headers) },
        reply,
        transport,
        true,
      )
    else if (data.type === "socket")
      await handleProxyWsOpen({ grant, path, protocols: data.protocols }, reply, transport)
    if (data.type === "fetch") running.delete(reply)
  }
  return {
    port: port2,
    stop() {
      over = true
      port1.close()
      for (const reply of running)
        for (const type of ["abort", "close"]) reply.dispatchEvent(new MessageEvent("message", { data: { type } }))
      running.clear()
    },
  }
}
