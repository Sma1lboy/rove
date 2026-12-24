import { useEffect } from "react"
import type { BridgeClient } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { everyVisible } from "../lib/every-visible.ts"
import { createStore } from "../store.ts"
import { dialog, toast } from "../ui.ts"
import { ConfirmDialog } from "../ui/controls/dialogs.tsx"
import { scheduleIdle } from "./boot/boot-cache.ts"
import { tc } from "./tui-copy.ts"

interface DaemonHealth {
  readonly stale: boolean
  readonly daemonVersion: string | null
  readonly bridgeVersion: string | null
}

export const daemonHealth = createStore<DaemonHealth>({ stale: false, daemonVersion: null, bridgeVersion: null })

const POLL_MS = 20_000
const INITIAL_DELAY_MS = 1500

async function check(client: BridgeClient): Promise<boolean> {
  try {
    const info = await client.request<{ stale: boolean; daemonVersion: string | null; bridgeVersion: string }>(
      "daemon.info",
    )
    const stale = info.stale || client.replaced.get()
    daemonHealth.set({ stale, daemonVersion: info.daemonVersion, bridgeVersion: info.bridgeVersion })
    return stale
  } catch {
    return daemonHealth.get().stale
  }
}

export function useDaemonHealth(client: BridgeClient): void {
  useEffect(() => {
    let cancelIdle: (() => void) | null = null
    const off = client.onOpen(() => {
      cancelIdle?.()
      cancelIdle = scheduleIdle(() => void check(client), INITIAL_DELAY_MS)
    })
    const offReplaced = client.replaced.subscribe(() => {
      if (!client.replaced.get()) return
      daemonHealth.set({ ...daemonHealth.get(), stale: true })
      toast(t("connect.updated"), "error", { label: t("layout.refreshRove"), run: () => refreshRove(client) })
    })
    const stop = everyVisible(POLL_MS, () => void check(client))
    return () => {
      cancelIdle?.()
      off()
      offReplaced()
      stop()
    }
  }, [client])
}

export function refreshRove(client: BridgeClient): void {
  if (!daemonHealth.get().stale) {
    toast(tc("update", "refresh.alreadyCurrent"), "error")
    return
  }
  dialog.set(
    <ConfirmDialog
      tone="primary"
      title={tc("update", "refresh.confirmTitle")}
      body={t("layout.refreshConfirm")}
      confirmLabel={tc("update", "refresh.confirmLabel")}
      onConfirm={async () => {
        await client.request("update.restart")
        toast(tc("update", "refresh.relaunching"))
        for (let i = 0; i < 20; i++) {
          await new Promise((resolve) => window.setTimeout(resolve, 1000))
          if (!(await check(client))) return
        }
        throw new Error(t("layout.refreshTimeout"))
      }}
    />,
  )
}
