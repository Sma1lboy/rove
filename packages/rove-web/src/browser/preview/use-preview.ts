import { useMemo, useState } from "react"
import type { BridgeClient } from "../../bridge.ts"
import { t } from "../../i18n/index.ts"
import type { ProxyFrameState } from "../browser-proxy-frame.ts"
import { askProxyGrant } from "../local-proxy-client.ts"
import type { PreviewTrouble, PreviewWatch } from "./frame-link.ts"

export function usePreview(client: BridgeClient, proxy: ProxyFrameState, reloads: number) {
  const [trouble, setTrouble] = useState<{ readonly what: PreviewTrouble; readonly at: string } | null>(null)
  const got = proxy.status === "ready" ? proxy.grant : null
  const grant = got && "origin" in got ? got : null
  const sealed = got !== null && "sealed" in got && got.sealed === true
  const at = grant ? `${grant.origin} ${reloads}` : ""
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
          : null,
    [client, grant, sealed, at],
  )
  const now = grant && trouble?.at === at ? trouble.what : null
  return {
    preview,
    sealed,
    trouble:
      grant && now
        ? t(now === "port" ? "browser.previewPort" : "browser.previewCookies", {
            port: new URL(grant.origin).port || "443",
            host: new URL(grant.origin).hostname,
          })
        : null,
  }
}
