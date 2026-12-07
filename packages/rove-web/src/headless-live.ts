import type { HeadlessLive, HeadlessMode } from "@sma1lboy/rove-core/engine/headless/live.ts"
import type { ScreenMode } from "@sma1lboy/rove-core/types/screen-chat.ts"
import { useEffect } from "react"
import type { AppModel } from "./model.ts"
import { createStore, useStore } from "./store.ts"
import type { Entry } from "./transcript-data.ts"

export const headlessLive = createStore<Readonly<Record<string, HeadlessLive | null>>>({})
export const doing = createStore<Readonly<Record<string, string>>>({})
export const liveKey = (taskId: string, tabId: string): string => `${taskId}/${tabId}`

interface LiveUpdate {
  readonly taskId: string
  readonly tabId: string
  readonly live: HeadlessLive | null
}

export function useHeadlessLive(
  model: AppModel,
  taskId: string,
  tabId: string | undefined,
  on: boolean,
): HeadlessLive | null {
  const key = tabId ? liveKey(taskId, tabId) : ""
  useEffect(() => {
    if (!on || !tabId) return
    const put = (live: HeadlessLive | null) => headlessLive.set({ ...headlessLive.get(), [key]: live })
    let gone = false
    const offEvent = model.client.on("live.update", (data) => {
      const update = data as LiveUpdate
      if (update.taskId === taskId && update.tabId === tabId) put(update.live)
    })
    const offOpen = model.client.onOpen(() => {
      model.client.request<{ live: HeadlessLive | null }>("live.subscribe", { taskId, tabId }).then(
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
  return useStore(headlessLive)[key] ?? null
}

const MODE_NAMES: Readonly<Record<HeadlessMode, ScreenMode>> = {
  default: "ask",
  acceptEdits: "acceptEdits",
  plan: "plan",
  auto: "auto",
  bypassPermissions: "bypass",
}
const CYCLE: readonly HeadlessMode[] = ["default", "acceptEdits", "plan", "auto"]

export const modeName = (mode: HeadlessMode): ScreenMode => MODE_NAMES[mode]
export function nextMode(mode: HeadlessMode, offered: readonly HeadlessMode[] = CYCLE): HeadlessMode {
  const cycle = CYCLE.filter((m) => offered.includes(m))
  return cycle[(cycle.indexOf(mode) + 1) % cycle.length] ?? mode
}

const squash = (text: string): string => text.replace(/\s+/g, "")
const RECENT = 12

export function unsettled(live: HeadlessLive, entries: readonly Entry[]): string {
  const said = squash(live.settled)
  if (said === "") return ""
  const kept = entries.slice(-RECENT).some((entry) => entry.role === "assistant" && squash(entry.text).includes(said))
  return kept ? "" : live.settled
}
