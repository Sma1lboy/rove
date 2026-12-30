import { loadSessionModel, sessionModels } from "../bots/bot-model.ts"
import { BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { requestErrorText } from "../lib/request-error.ts"
import type { AppModel } from "../model.ts"
import { createStore } from "../store.ts"
import { liveKey } from "../transcript/headless-live.ts"
import { toast } from "../ui.ts"
import type { EnginePins } from "./engine-set.ts"

interface HeldSwitch {
  readonly id: string
  readonly tabId: string
  readonly waits?: string
  readonly at?: number
  readonly lastError?: string
  readonly restart?: EnginePins
}

export const sessionPicks = createStore<Readonly<Record<string, EnginePins>>>({})
const unsent = new Map<string, EnginePins>()
const sending = new Map<string, Promise<void>>()
const watched = new Set<string>()
const told = new Set<string>()
let loads = 0

export const switchSent = (key: string): Promise<void> | undefined => sending.get(key)

export function goesBehindSwitch(key: string, answering: boolean): boolean {
  if (key in sessionPicks.get()) return true
  const { next, nextLetsPass } = sessionModels.get()[key] ?? {}
  return next !== undefined && !(nextLetsPass && answering)
}

const failure = (code: string | undefined): string =>
  t(code === "CANNOT_RESUME" ? "enginePick.failResume" : "enginePick.failApply")

const failedSwitch = (item: HeldSwitch): boolean => item.restart !== undefined && item.waits === "unsure"

const readAgain = (model: AppModel, taskId: string, tabId: string) =>
  loadSessionModel(model, taskId, tabId, `pick-${++loads}`)

export function tellFailedSwitches(model: AppModel, taskId: string, items: readonly HeldSwitch[]): void {
  for (const item of items.filter(failedSwitch)) {
    const once = `${taskId}/${item.id}/${item.at}`
    if (told.has(once)) continue
    told.add(once)
    toast(failure(item.lastError), "error")
    /* act-ok: 1 a failed switch was already said */
    void model.client.request("queue.cancel", { id: item.id, taskId }).catch(() => {})
    void readAgain(model, taskId, item.tabId)
  }
}

function watchSwitch(model: AppModel, taskId: string, tabId: string): void {
  const key = liveKey(taskId, tabId)
  if (watched.has(key)) return
  watched.add(key)
  let seen: string | null | undefined = null
  const look = async () => {
    const stamp = model.tasks.get()?.tasks.find((row) => row.id === taskId)?.tabStatus?.[tabId]?.queue
    if (stamp === seen) return
    seen = stamp
    const reply = await model.client
      .request<{ items?: readonly HeldSwitch[] }>("queue.list", { taskId })
      .catch(() => null)
    if (!reply) return
    const own = (reply.items ?? []).filter((item) => item.tabId === tabId && item.restart)
    tellFailedSwitches(model, taskId, own)
    if (own.every(failedSwitch) && watched.delete(key)) off()
  }
  const off = model.tasks.subscribe(() => void look())
  void look()
}

export function pickSession(
  model: AppModel,
  at: { readonly taskId: string; readonly tabId: string; readonly stopped?: boolean },
  pins: EnginePins,
): Promise<void> {
  const { taskId, tabId } = at
  const key = liveKey(taskId, tabId)
  sessionPicks.set({ ...sessionPicks.get(), [key]: { ...sessionPicks.get()[key], ...pins } })
  unsent.set(key, { ...unsent.get(key), ...pins })
  const going = sending.get(key)
  if (going) return going
  const send = async () => {
    while (true) {
      const next = unsent.get(key)
      if (!next) return
      unsent.delete(key)
      try {
        /* act-ok: 1 the pick shows before the reply */
        const { applied } = await model.client.request<{ applied: string }>("tab.setEngine", {
          taskId,
          tabId,
          ...next,
          ...(at.stopped ? { when: "after-turn" } : {}),
        })
        if (applied === "after-turn") watchSwitch(model, taskId, tabId)
      } catch (err) {
        const code = err instanceof BridgeRequestError ? err.code : undefined
        toast(code === "CANNOT_RESUME" || code === "RESTART_FAILED" ? failure(code) : requestErrorText(err), "error")
      }
      await readAgain(model, taskId, tabId)
    }
  }
  const run = send().finally(() => {
    sending.delete(key)
    const { [key]: _shown, ...rest } = sessionPicks.get()
    sessionPicks.set(rest)
  })
  sending.set(key, run)
  return run
}
