import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { useEffect } from "react"
import type { BridgeClient } from "../bridge.ts"
import { everyVisible } from "../lib/every-visible.ts"
import { ts } from "../settings/settings-copy.ts"
import { createStore } from "../store.ts"
import { toast } from "../ui.ts"

export const skillMissing = createStore<readonly string[]>([])

const POLL_MS = 30_000

export function checkSkill(client: BridgeClient): Promise<void> {
  return client.request<{ engines: string[] }>("skill.missing").then(
    (r) => skillMissing.set(r.engines),
    () => {},
  )
}

export function useSkillStatus(client: BridgeClient): void {
  useEffect(() => {
    const off = client.onOpen(() => void checkSkill(client))
    const stop = everyVisible(POLL_MS, () => void checkSkill(client))
    return () => {
      off()
      stop()
    }
  }, [client])
}

export function installSkill(client: BridgeClient): Promise<void> {
  return client
    .request<{ error: string | null }>("skill.install") // act-ok: 3 install button waits with busy
    .then((r) => {
      if (r.error) toast(ts("engines.skill.failed", { reason: r.error }), "error")
    })
    .catch((e) => toast(errorText(e), "error"))
    .then(() => checkSkill(client))
}
