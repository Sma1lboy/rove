import { useEffect, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import type { FrameProbe } from "./browser-url.ts"

export type LoopbackProbeStatus = "idle" | "checking" | "ok" | "unreachable" | "refuses"

export async function probeLoopbackUrl(
  client: Pick<BridgeClient, "request">,
  url: string,
  origin?: string,
): Promise<"ok" | "unreachable" | "refuses"> {
  try {
    const res = await client.request<FrameProbe>("browser.probeLocal", {
      url,
      ...(origin ? { origin } : {}),
    })
    if (!res.reachable) return "unreachable"
    if (!res.frameable) return "refuses"
    return "ok"
  } catch {
    return "ok"
  }
}

export function useLoopbackProbe(
  client: BridgeClient,
  url: string,
  enabled: boolean,
  reloads: number,
): LoopbackProbeStatus {
  const [status, setStatus] = useState<LoopbackProbeStatus>(() => (enabled ? "checking" : "idle"))
  useEffect(() => {
    void reloads
    if (!enabled || !url) {
      setStatus("idle")
      return
    }
    let live = true
    setStatus("checking")
    const origin = typeof window !== "undefined" ? window.location.origin : undefined
    void probeLoopbackUrl(client, url, origin).then((result) => {
      if (live) setStatus(result)
    })
    return () => {
      live = false
    }
  }, [client, url, enabled, reloads])
  return status
}
