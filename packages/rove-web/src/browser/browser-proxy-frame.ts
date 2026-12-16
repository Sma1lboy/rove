import { useEffect, useState } from "react"
import { type BridgeClient, BridgeRequestError } from "../bridge.ts"
import { relayed } from "../relay/relay-transport.ts"
import { useStore } from "../store.ts"
import { loopbackPort } from "./browser-url.ts"
import {
  buildProxyFrameUrl,
  cachedProxyGrant,
  isProxyPortApproved,
  isProxyWorkerReady,
  proxyGrantEpoch,
  requestProxyGrant,
  watchProxyReconnect,
} from "./local-proxy-client.ts"

export type ProxyFrameState =
  | { readonly status: "idle" }
  | { readonly status: "confirm"; readonly port: number; readonly host: string }
  | { readonly status: "loading"; readonly port: number; readonly host: string }
  | { readonly status: "ready"; readonly port: number; readonly host: string; readonly src: string }
  | {
      readonly status: "error"
      readonly port: number
      readonly host: string
      readonly code: string
      readonly error: string
    }

function resolveCachedProxyState(
  url: string,
  enabled: boolean,
  port: number | null,
  host: string,
  approved: boolean,
  reloads: number,
): ProxyFrameState {
  if (!enabled || port === null) return { status: "idle" }
  if (!approved) return { status: "confirm", port, host }
  if (reloads === 0 && isProxyWorkerReady()) {
    const cached = cachedProxyGrant(port)
    if (cached) return { status: "ready", port, host, src: buildProxyFrameUrl(cached, url) }
  }
  return { status: "loading", port, host }
}

export function useLocalProxyFrame(
  client: BridgeClient,
  url: string,
  enabled: boolean,
  reloads: number,
  hostKey: string | undefined,
): ProxyFrameState {
  useStore(proxyGrantEpoch)
  const port = enabled ? loopbackPort(url) : null
  const host = enabled ? new URL(url).host : ""
  const approved = port !== null && isProxyPortApproved(port, hostKey)
  const cached =
    enabled && port !== null && approved && reloads === 0 && isProxyWorkerReady() ? cachedProxyGrant(port) : undefined
  const [state, setState] = useState<ProxyFrameState>(() =>
    resolveCachedProxyState(url, enabled, port, host, approved, reloads),
  )

  useEffect(() => {
    watchProxyReconnect(client)
  }, [client])

  useEffect(() => {
    if (!enabled || port === null) {
      setState({ status: "idle" })
      return
    }
    if (!approved) {
      setState({ status: "confirm", port, host })
      return
    }
    if (cached) {
      setState({ status: "ready", port, host, src: buildProxyFrameUrl(cached, url) })
      return
    }
    let live = true
    setState({ status: "loading", port, host })
    requestProxyGrant(client, port, relayed, { refresh: reloads > 0 }).then(
      (grant) => {
        if (!live) return
        setState({ status: "ready", port, host, src: buildProxyFrameUrl(grant, url) })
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
        setState({ status: "error", port, host, code, error })
      },
    )
    return () => {
      live = false
    }
  }, [client, url, enabled, port, host, approved, reloads, cached])

  return state
}
