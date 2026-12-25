import { useMemo, useState } from "react"
import type { BridgeClient } from "../../bridge.ts"
import { t } from "../../i18n/index.ts"
import type { ProxyFrameState } from "../browser-proxy-frame.ts"
import { askProxyGrant } from "../local-proxy-client.ts"
import type { PreviewTrouble, PreviewWatch } from "./frame-link.ts"

export function usePreview(client: BridgeClient, proxy: ProxyFrameState, reloads: number) {
  const [trouble, setTrouble] = useState<{ readonly what: PreviewTrouble; readonly at: string } | null>(null)
  const grant = proxy.status === "ready" && "origin" in proxy.grant ? proxy.grant : null
  const at = grant ? `${grant.origin} ${reloads}` : ""
  const preview = useMemo<PreviewWatch | null>(
    () =>
      grant && {
        grant,
        renew: async () => {
          const next = await askProxyGrant(client, grant.port)
          if (!("origin" in next)) throw new Error("the preview has no address of its own")
          return next
        },
        onTrouble: (what) => setTrouble({ what, at }),
      },
    [client, grant, at],
  )
  const now = grant && trouble?.at === at ? trouble.what : null
  return {
    preview,
    trouble:
      grant && now
        ? t(now === "port" ? "browser.previewPort" : "browser.previewCookies", {
            port: new URL(grant.origin).port || "443",
            host: new URL(grant.origin).hostname,
          })
        : null,
  }
}
