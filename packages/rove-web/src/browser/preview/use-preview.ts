import { useMemo, useState } from "react"
import type { BridgeClient } from "../../bridge.ts"
import { t } from "../../i18n/index.ts"
import { relayTransportInstance } from "../../relay/relay-transport.ts"
import type { ProxyFrameState } from "../browser-proxy-frame.ts"
import { askProxyGrant } from "../local-proxy-client.ts"
import type { PreviewTrouble, PreviewWatch } from "./frame-link.ts"
import { servePreview } from "./relay-serve.ts"

const SAID = { port: "browser.previewPort", cookies: "browser.previewCookies", away: "browser.previewAway" } as const

export function usePreview(client: BridgeClient, proxy: ProxyFrameState, reloads: number) {
  const [trouble, setTrouble] = useState<{ readonly what: PreviewTrouble; readonly at: string } | null>(null)
  const got = proxy.status === "ready" ? proxy.grant : null
  const grant = got && "origin" in got ? got : null
  const sealed = got !== null && "sealed" in got && got.sealed === true
  const outer = got && "outer" in got ? got.outer : undefined
  const devPort = got?.port ?? 0
  const origin = grant?.origin ?? outer
  const at = origin ? `${origin} ${reloads}` : ""
  const preview = useMemo<PreviewWatch | null>(
    () =>
      grant
        ? {
            origin: grant.origin,
            own: {
              ticket: grant.ticket,
              asked: grant.asked,
              renew: async () => {
                const next = await askProxyGrant(client, grant.port)
                if (!("origin" in next)) throw new Error("the preview has no address of its own")
                return next
              },
            },
            onTrouble: (what) => setTrouble({ what, at }),
          }
        : sealed
          ? { origin: "null", onTrouble: () => {} }
          : outer
            ? {
                origin: outer,
                admit: async (nonce) => {
                  const relay = relayTransportInstance()
                  if (!relay) throw new Error("the relay is gone")
                  const proof = await client.request<object>("browser.previewProof", { port: devPort, nonce })
                  return { proof, ...servePreview(client, devPort, relay) }
                },
                onTrouble: (what) => setTrouble({ what, at }),
              }
            : null,
    [client, grant, sealed, outer, devPort, at],
  )
  const now = origin && trouble?.at === at ? trouble.what : null
  return {
    preview,
    sealed,
    roveAt: got && "roveAt" in got ? got.roveAt : undefined,
    alone: outer === undefined,
    trouble:
      origin && now
        ? t(SAID[now], {
            port: new URL(origin).port || "443",
            host: new URL(origin).hostname.replace(outer ? /^[^.]+\./ : "", ""),
          })
        : null,
  }
}
