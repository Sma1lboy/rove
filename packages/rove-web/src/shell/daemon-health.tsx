import { useEffect } from "react"
import type { BridgeClient } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { everyVisible } from "../lib/every-visible.ts"
import { once } from "../lib/press/once.ts"
import { createStore } from "../store.ts"
import { toast } from "../ui.ts"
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

const SAID = "rove.daemonNote"
const NOTE_MS = 12_000

function sayOnce(note: string): void {
  if (sessionStorage.getItem(SAID) === note) return
  sessionStorage.setItem(SAID, note)
  toast(note, "error", undefined, NOTE_MS)
}

async function check(client: BridgeClient): Promise<boolean> {
  try {
    const info = await client.request<{
      stale: boolean
      daemonVersion: string | null
      bridgeVersion: string
      note?: string
    }>("daemon.info")
    if (info.note) sayOnce(info.note)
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

export const REFRESH_PRESS = "refresh-rove"

export function refreshRove(client: BridgeClient): void {
  if (!daemonHealth.get().stale) {
    toast(tc("update", "refresh.alreadyCurrent"), "error")
    return
  }
  void once(
    REFRESH_PRESS,
    t("layout.refreshing"),
    async () => {
      await client.request("update.restart")
      for (let i = 0; i < 20; i++) {
        await new Promise((resolve) => window.setTimeout(resolve, 1000))
        if (!(await check(client))) return
      }
      throw new Error(t("layout.refreshTimeout"))
    },
    { taskId: REFRESH_PRESS },
  ).catch((err) => toast(err instanceof Error ? err.message : String(err), "error"))
}
