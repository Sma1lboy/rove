import { type Site, hostOf } from "@sma1lboy/rove-core/lib/pure/preview/lan-address.ts"
import { useEffect, useMemo, useState } from "react"
import { type BridgeClient, BridgeRequestError } from "../bridge.ts"
import { relayed } from "../relay/relay-transport.ts"
import { useStore } from "../store.ts"
import {
  type LocalProxyGrant,
  buildProxyFrameUrl,
  proxyGrantEpoch,
  readyProxyGrant,
  requestProxyGrant,
  watchProxyReconnect,
} from "./local-proxy-client.ts"
import { type PortHome, siteKey } from "./preview/port-home.ts"

type GrantState =
  | { readonly status: "idle" }
  | { readonly status: "loading"; readonly key: string; readonly host: string }
  | {
      readonly status: "ready"
      readonly key: string
      readonly host: string
      readonly site: Site
      readonly grant: LocalProxyGrant
    }
  | {
      readonly status: "error"
      readonly key: string
      readonly host: string
      readonly code: string
      readonly error: string
      readonly kind: string
    }

export type ProxyFrameState =
  | Exclude<GrantState, { status: "ready" }>
  | (Extract<GrantState, { status: "ready" }> & { readonly src: string })

export function useLocalProxyFrame(
  client: BridgeClient,
  url: string,
  wanted: Site | null,
  reloads: number,
  home?: PortHome,
): ProxyFrameState {
  const epoch = useStore(proxyGrantEpoch)
  const key = wanted ? siteKey(wanted, home) : ""
  // biome-ignore lint/correctness/useExhaustiveDependencies: the key says all there is to know of the site
  const site = useMemo(() => wanted, [key])
  const host = site ? hostOf(site) : ""
  const cached = site && reloads === 0 ? readyProxyGrant(site, home) : undefined
  const [state, setState] = useState<GrantState>(() =>
    !site
      ? { status: "idle" }
      : cached
        ? { status: "ready", key, host, site, grant: cached }
        : { status: "loading", key, host },
  )

  useEffect(() => {
    watchProxyReconnect(client)
  }, [client])

  // biome-ignore lint/correctness/useExhaustiveDependencies: a reconnect asks again, also for a grant that failed
  useEffect(() => {
    if (!site) {
      setState({ status: "idle" })
      return
    }
    if (cached) {
      setState({ status: "ready", key, host, site, grant: cached })
      return
    }
    let live = true
    setState({ status: "loading", key, host })
    requestProxyGrant(client, site, relayed, { refresh: reloads > 0, home }).then(
      (grant) => {
        if (!live) return
        setState({ status: "ready", key, host, site, grant })
      },
      (err: unknown) => {
        if (!live) return
        const code =
          err instanceof BridgeRequestError
            ? err.code
            : err instanceof Error && err.message === "SW_UNAVAILABLE"
              ? "SW_UNAVAILABLE"
              : "PROXY_ERROR"
        const error = err instanceof Error ? err.message : String(err)
        const kind = err instanceof BridgeRequestError ? String(err.detail?.kind ?? "") : ""
        setState({ status: "error", key, host, code, error, kind })
      },
    )
    return () => {
      live = false
    }
  }, [client, site, key, host, reloads, cached, epoch])

  if (state.status !== "ready") return state
  if (state.key !== key) return site ? { status: "loading", key, host } : { status: "idle" }
  return { ...state, src: buildProxyFrameUrl(state.grant, url) }
}
