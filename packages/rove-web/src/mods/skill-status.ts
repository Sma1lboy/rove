import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import type { BridgeClient } from "../bridge.ts"
import { ts } from "../settings/settings-copy.ts"
import { toast } from "../ui.ts"

export function installSkill(client: BridgeClient): Promise<void> {
  return client
    .request<{ error: string | null }>("skill.install") // act-ok: 3 install button waits with busy
    .then((r) => {
      if (r.error) toast(ts("engines.skill.failed", { reason: r.error }), "error")
    })
    .catch((e) => toast(errorText(e), "error"))
}
