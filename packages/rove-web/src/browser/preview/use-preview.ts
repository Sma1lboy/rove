import { useCallback, useMemo, useRef, useState } from "react"
import type { BridgeClient } from "../../bridge.ts"
import { t } from "../../i18n/index.ts"
import { relayTransportInstance } from "../../relay/relay-transport.ts"
import type { ProxyFrameState } from "../browser-proxy-frame.ts"
import { askProxyGrant } from "../local-proxy-client.ts"
import type { PreviewTrouble, PreviewWatch } from "./frame-link.ts"
import { type PortHome, askedOf } from "./port-home.ts"
import { servePreview } from "./relay-serve.ts"

const SAID = { port: "browser.previewPort", cookies: "browser.previewCookies", away: "browser.previewAway" } as const

export function usePreview(
  client: BridgeClient,
  proxy: ProxyFrameState,
  reloads: number,
  home?: PortHome,
  openDirect?: () => void,
) {
  const [trouble, setTrouble] = useState<{ readonly what: keyof typeof SAID; readonly at: string } | null>(null)
  const homeNow = useRef(home)
  homeNow.current = home
  const direct = useRef(openDirect)
  direct.current = openDirect
  const got = proxy.status === "ready" ? proxy.grant : null
  const grant = got && "origin" in got ? got : null
  const sealed = got !== null && "sealed" in got && got.sealed === true
  const outer = got && "outer" in got ? got.outer : undefined
  const site = proxy.status === "ready" ? proxy.site : null
  const origin = grant?.origin ?? outer
  const at = origin ? `${origin} ${reloads}` : ""
  const onTrouble = useCallback(
    (what: PreviewTrouble) => {
      if (direct.current) direct.current()
      else if (what !== "calls") setTrouble({ what, at })
    },
    [at],
  )
  const preview = useMemo<PreviewWatch | null>(
    () =>
      !site
        ? null
        : grant
          ? {
              origin: grant.origin,
              own: {
                ticket: grant.ticket,
                asked: grant.asked,
                renew: async () => {
                  const next = await askProxyGrant(client, site, homeNow.current)
                  if (!("origin" in next)) throw new Error("the preview has no address of its own")
                  return next
                },
              },
              onTrouble,
            }
          : sealed
            ? { origin: "null", onTrouble: () => {} }
            : outer
              ? {
                  origin: outer,
                  admit: async (nonce) => {
                    const relay = relayTransportInstance()
                    if (!relay) throw new Error("the relay is gone")
                    const proof = await client.request<object>("browser.previewProof", {
                      ...askedOf(site, homeNow.current),
                      nonce,
                    })
                    return { proof, ...servePreview(client, site, relay, homeNow.current) }
                  },
                  onTrouble,
                }
              : null,
    [client, grant, sealed, outer, site, onTrouble],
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
