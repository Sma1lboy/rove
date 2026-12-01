import type { ReleaseChannel } from "@sma1lboy/rove-core/release-channels.ts"
import { type UpdateInfo, checkLatestVersion } from "@sma1lboy/rove-core/version.ts"
import { useState } from "react"

type Checked = { readonly channel: ReleaseChannel; readonly info: UpdateInfo | null }

export type UpdateCheck = {
  readonly state: "idle" | "checking" | "done"
  readonly info: UpdateInfo | null
  readonly press: () => void
}

export function useUpdateCheck(channel: ReleaseChannel, openUpdatePage: (() => void) | undefined): UpdateCheck {
  const [checking, setChecking] = useState(false)
  const [checked, setChecked] = useState<Checked | null>(null)
  const current = checked?.channel === channel ? checked : null
  async function run(): Promise<void> {
    setChecking(true)
    const info = await checkLatestVersion({ force: true, channel })
    setChecked({ channel, info })
    setChecking(false)
  }
  return {
    state: checking ? "checking" : current ? "done" : "idle",
    info: current?.info ?? null,
    press: () => {
      if (checking) return
      if (current?.info?.hasUpdate) openUpdatePage?.()
      else void run()
    },
  }
}
