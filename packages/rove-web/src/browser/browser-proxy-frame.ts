import { useEffect, useState } from "react"
import { type BridgeClient, BridgeRequestError } from "../bridge.ts"
import { relayed } from "../relay/relay-transport.ts"
import { useStore } from "../store.ts"
import { loopbackPort } from "./browser-url.ts"
import {
  type LocalProxyGrant,
  buildProxyFrameUrl,
  proxyGrantEpoch,
  readyProxyGrant,
  requestProxyGrant,
  watchProxyReconnect,
} from "./local-proxy-client.ts"
import { isProxyPortApproved } from "./preview/approved-ports.ts"
import type { PortHome } from "./preview/port-home.ts"

type GrantState =
  | { readonly status: "idle" }
  | { readonly status: "confirm"; readonly port: number; readonly host: string }
  | { readonly status: "loading"; readonly port: number; readonly host: string }
  | { readonly status: "ready"; readonly port: number; readonly host: string; readonly grant: LocalProxyGrant }
  | {
      readonly status: "error"
      readonly port: number
      readonly host: string
      readonly code: string
      readonly error: string
      readonly kind: string
    }

export type ProxyFrameState =
  | Exclude<GrantState, { status: "ready" }>
  | (Extract<GrantState, { status: "ready" }> & { readonly src: string })

function resolveCachedProxyState(
  enabled: boolean,
  port: number | null,
  host: string,
  approved: boolean,
  reloads: number,
  home: PortHome | undefined,
): GrantState {
  if (!enabled || port === null) return { status: "idle" }
  if (!approved) return { status: "confirm", port, host }
  if (reloads === 0) {
    const cached = readyProxyGrant(port, home)
    if (cached) return { status: "ready", port, host, grant: cached }
  }
  return { status: "loading", port, host }
}

export function useLocalProxyFrame(
  client: BridgeClient,
  url: string,
  enabled: boolean,
  reloads: number,
  hostKey: string | undefined,
  home?: PortHome,
): ProxyFrameState {
  const epoch = useStore(proxyGrantEpoch)
  const port = enabled ? loopbackPort(url) : null
  const host = enabled ? new URL(url).host : ""
  const approved = port !== null && isProxyPortApproved(port, hostKey, home?.machine)
  const cached = enabled && port !== null && approved && reloads === 0 ? readyProxyGrant(port, home) : undefined
  const [state, setState] = useState<GrantState>(() =>
    resolveCachedProxyState(enabled, port, host, approved, reloads, home),
  )

  useEffect(() => {
    watchProxyReconnect(client)
  }, [client])

  // biome-ignore lint/correctness/useExhaustiveDependencies: a reconnect asks again, also for a grant that failed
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
      setState({ status: "ready", port, host, grant: cached })
      return
    }
    let live = true
    setState({ status: "loading", port, host })
    requestProxyGrant(client, port, relayed, { refresh: reloads > 0, home }).then(
      (grant) => {
        if (!live) return
        setState({ status: "ready", port, host, grant })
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
        setState({ status: "error", port, host, code, error, kind })
      },
    )
    return () => {
      live = false
    }
  }, [client, enabled, port, host, approved, reloads, cached, epoch, home?.taskId, home?.machine])

  if (state.status !== "ready") return state
  if (state.port !== port) return port === null ? { status: "idle" } : { status: "loading", port, host }
  return { ...state, src: buildProxyFrameUrl(state.grant, url) }
}
