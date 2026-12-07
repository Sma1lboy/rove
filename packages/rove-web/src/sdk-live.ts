import type { SdkLive, SdkMode } from "@sma1lboy/rove-core/engine/claude-code-local/sdk-live.ts"
import type { ScreenMode } from "@sma1lboy/rove-core/types/screen-chat.ts"
import { useEffect } from "react"
import type { AppModel } from "./model.ts"
import { createStore, useStore } from "./store.ts"
import type { Entry } from "./transcript-data.ts"

export const sdkLive = createStore<Readonly<Record<string, SdkLive | null>>>({})
export const liveKey = (taskId: string, tabId: string): string => `${taskId}/${tabId}`

interface LiveUpdate {
  readonly taskId: string
  readonly tabId: string
  readonly live: SdkLive | null
}

export function useSdkLive(model: AppModel, taskId: string, tabId: string | undefined, on: boolean): SdkLive | null {
  const key = tabId ? liveKey(taskId, tabId) : ""
  useEffect(() => {
    if (!on || !tabId) return
    const put = (live: SdkLive | null) => sdkLive.set({ ...sdkLive.get(), [key]: live })
    let gone = false
    const offEvent = model.client.on("live.update", (data) => {
      const update = data as LiveUpdate
      if (update.taskId === taskId && update.tabId === tabId) put(update.live)
    })
    const offOpen = model.client.onOpen(() => {
      model.client.request<{ live: SdkLive | null }>("live.subscribe", { taskId, tabId }).then(
        (reply) => gone || put(reply.live),
        () => {},
      )
    })
    return () => {
      gone = true
      offEvent()
      offOpen()
      void model.client.request("live.unsubscribe", { taskId, tabId }).catch(() => {})
    }
  }, [model, taskId, tabId, key, on])
  return useStore(sdkLive)[key] ?? null
}

const MODE_NAMES: Readonly<Record<SdkMode, ScreenMode>> = {
  default: "ask",
  acceptEdits: "acceptEdits",
  plan: "plan",
  auto: "auto",
  bypassPermissions: "bypass",
}
const CYCLE: readonly SdkMode[] = ["default", "acceptEdits", "plan", "auto"]

export const modeName = (mode: SdkMode): ScreenMode => MODE_NAMES[mode]
export const nextMode = (mode: SdkMode): SdkMode => CYCLE[(CYCLE.indexOf(mode) + 1) % CYCLE.length] as SdkMode

const squash = (text: string): string => text.replace(/\s+/g, "")
const RECENT = 12

export function unsettled(live: SdkLive, entries: readonly Entry[]): string {
  const said = squash(live.settled)
  if (said === "") return ""
  const kept = entries.slice(-RECENT).some((entry) => entry.role === "assistant" && squash(entry.text).includes(said))
  return kept ? "" : live.settled
}
