import type { HeadlessFollowUp, HeadlessLive, HeadlessMode } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { openQuestion } from "@sma1lboy/rove-core/engine/headless/question.ts"
import type { TurnProgress } from "@sma1lboy/rove-core/engine/headless/turn-progress.ts"
import type { ScreenMode } from "@sma1lboy/rove-core/types/screen-chat.ts"
import { useEffect } from "react"
import { BOT_QUIET, saysQuiet, withoutQuietLine } from "../bots/bots.ts"
import { requestErrorText } from "../lib/request-error.ts"
import type { AppModel } from "../model.ts"
import { createStore, useStore } from "../store.ts"
import { toast } from "../ui.ts"
import type { Entry } from "./transcript-data.ts"

export const headlessLive = createStore<Readonly<Record<string, HeadlessLive | null>>>({})
interface HeldProgress {
  readonly progress: TurnProgress | null
  readonly skew: number
}
export const turnProgress = createStore<Readonly<Record<string, HeldProgress>>>({})
export const keptFollowUps = createStore<Readonly<Record<string, readonly HeadlessFollowUp[]>>>({})
export const doing = createStore<Readonly<Record<string, string>>>({})
export const liveKey = (taskId: string, tabId: string): string => `${taskId}/${tabId}`

export const skipOf = (ask: HeadlessLive["ask"] | undefined): string | undefined =>
  ask && !ask.options.some((option) => option.key === "deny") ? "deny" : undefined

export const answerAsk = (
  model: AppModel,
  taskId: string,
  tabId: string,
  id: string | undefined,
  key: string,
): Promise<unknown> =>
  model.client
    .request(
      "live.control", // act-ok: 1 picked answer locks the question
      { taskId, tabId, op: "answer", id, key },
    )
    .catch((e) => {
      toast(requestErrorText(e), "error")
      throw e
    })

interface LiveUpdate {
  readonly taskId: string
  readonly tabId: string
  readonly live: HeadlessLive | null
  readonly kept?: readonly HeadlessFollowUp[]
  readonly at?: number
}

const watchers = new Map<string, number>()

export function useHeadlessLive(
  model: AppModel,
  taskId: string,
  tabId: string | undefined,
  on: boolean,
): HeadlessLive | null {
  const key = tabId ? liveKey(taskId, tabId) : ""
  useEffect(() => {
    if (!on || !tabId) return
    let last = ""
    const put = ({ live, kept = [], at }: Pick<LiveUpdate, "live" | "kept" | "at">) => {
      if (kept.length > 0 || keptFollowUps.get()[key]?.length)
        keptFollowUps.set({ ...keptFollowUps.get(), [key]: kept })
      const { progress = null, ...rest } = live ?? {}
      turnProgress.set({ ...turnProgress.get(), [key]: { progress, skew: at === undefined ? 0 : at - Date.now() } })
      const now = JSON.stringify(live && rest)
      if (now === last) return
      last = now
      headlessLive.set({ ...headlessLive.get(), [key]: live && (rest as HeadlessLive) })
    }
    let gone = false
    watchers.set(key, (watchers.get(key) ?? 0) + 1)
    const offEvent = model.client.on("live.update", (data) => {
      const update = data as LiveUpdate
      if (update.taskId === taskId && update.tabId === tabId) put(update)
    })
    const offOpen = model.client.onOpen(() => {
      model.client.request<Pick<LiveUpdate, "live" | "kept" | "at">>("live.subscribe", { taskId, tabId }).then(
        (reply) => gone || put(reply),
        () => {},
      )
    })
    return () => {
      gone = true
      offEvent()
      offOpen()
      const left = (watchers.get(key) ?? 1) - 1
      if (left > 0) return void watchers.set(key, left)
      watchers.delete(key)
      void model.client.request("live.unsubscribe", { taskId, tabId }).catch(() => {})
    }
  }, [model, taskId, tabId, key, on])
  return useStore(headlessLive)[key] ?? null
}

export function questionNow(taskId: string, tabId: string): string | undefined {
  const live = headlessLive.get()[liveKey(taskId, tabId)]
  return live ? openQuestion(live.ask) : undefined
}

const MODE_NAMES: Readonly<Record<HeadlessMode, ScreenMode>> = {
  default: "ask",
  acceptEdits: "acceptEdits",
  plan: "plan",
  auto: "auto",
  bypassPermissions: "bypass",
}

export const modeName = (mode: HeadlessMode): ScreenMode => MODE_NAMES[mode]

export interface ModeWant {
  readonly mode: HeadlessMode
  readonly since: number
}
export const wantMode = (mode: HeadlessMode, live: Pick<HeadlessLive, "modeError">): ModeWant => ({
  mode,
  since: live.modeError?.at ?? 0,
})
export type ModeVerdict =
  | { readonly state: "idle" | "pending" | "done" }
  | { readonly state: "failed"; readonly message: string }
export function modeVerdict(want: ModeWant | null, live: Pick<HeadlessLive, "mode" | "modeError">): ModeVerdict {
  if (!want) return { state: "idle" }
  if (live.mode === want.mode) return { state: "done" }
  const err = live.modeError
  if (err && err.at !== want.since) return { state: "failed", message: err.message }
  return { state: "pending" }
}

const squash = (text: string): string => text.replace(/\s+/g, "")
const RECENT = 12

export function liveQuiet(text: string, streaming = false): boolean {
  const trimmed = text.trim()
  if (saysQuiet(trimmed)) return true
  return streaming && trimmed !== "" && BOT_QUIET.startsWith(trimmed)
}

export function unsettled(live: HeadlessLive, entries: readonly Entry[]): string {
  if (liveQuiet(live.settled)) return ""
  const said = squash(live.settled)
  if (said === "" || (live.error && squash(live.error) === said)) return ""
  const newest = Date.parse(entries.at(-1)?.at ?? "")
  if (live.settledAt !== undefined && newest > live.settledAt) return ""
  const kept = entries.slice(-RECENT).some((entry) => entry.role === "assistant" && squash(entry.text).includes(said))
  return kept ? "" : live.settled
}

export function unwritten(
  live: Pick<HeadlessLive, "text" | "settled" | "working">,
  entries: readonly Entry[],
  startedAt = 0,
): string {
  if (liveQuiet(live.text, live.working)) return ""
  const text = withoutQuietLine(live.text)
  const last = entries.filter((entry) => entry.role === "assistant" && entry.text !== "").at(-1)
  const said = squash(text)
  const wholeSeconds = Math.floor(startedAt / 1000) * 1000
  if (said === "" || !last || Date.parse(last.at) < wholeSeconds) return text
  if (last !== entries.at(-1)) return squash(last.text) === said ? "" : text
  const all = squash(last.text)
  const before = squash(live.settled)
  const from = before === "" ? -1 : all.lastIndexOf(before)
  return all.startsWith(said, from < 0 ? 0 : from + before.length) ? "" : text
}
