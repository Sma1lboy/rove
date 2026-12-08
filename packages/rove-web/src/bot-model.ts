import type { HeadlessLive, HeadlessModel } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { useEffect } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import type { PickerEngine } from "./engine-dialog.tsx"
import { headlessLive, liveKey } from "./headless-live.ts"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { createStore, useStore } from "./store.ts"
import { UNKNOWN, normalizeModel } from "./usage-data.ts"

export interface SessionModelReply {
  readonly engine: string | null
  readonly model: string | null
  readonly source: "live" | "configured" | "history" | "default"
  readonly models?: readonly HeadlessModel[] | null
}

export interface OptimisticModelPick {
  readonly engine: string
  readonly from: string
  readonly model: string
}

export const knownEngines = createStore<readonly PickerEngine[]>([])
export const sessionModels = createStore<Readonly<Record<string, SessionModelReply>>>({})
export const botModelOptimistic = createStore<Readonly<Record<string, OptimisticModelPick>>>({})

const CLAUDE_FAMILY = /^claude-(fable|opus|sonnet|haiku)-(\d+)(?:-(\d+))?(?:-\d{8})?(\[[^\]]+\])?$/i
const CLAUDE_ALIAS = /^(fable|opus|sonnet|haiku)(\[[^\]]+\])?$/i

const titleWord = (word: string): string => word.slice(0, 1).toUpperCase() + word.slice(1).toLowerCase()

export function formatModelLabel(
  engineId: string,
  modelId: string,
  models: readonly { readonly id: string; readonly label?: string }[] = [],
): string {
  const raw = modelId.trim()
  if (!raw) return ""
  const norm = normalizeModel(engineId || UNKNOWN, raw)
  if (norm === UNKNOWN) return ""
  const hit = models.find((m) => (m.id === raw || m.id === norm) && m.label)
  if (hit?.label) return hit.label
  const full = CLAUDE_FAMILY.exec(norm)
  if (full) {
    const [, family = "", major = "", minor, suffix = ""] = full
    const version = minor ? `${major}.${minor}` : major
    return `${titleWord(family)} ${version}${suffix ? ` ${suffix}` : ""}`
  }
  const alias = CLAUDE_ALIAS.exec(norm)
  if (alias && (!engineId || engineId === "claude")) {
    const [, family = "", suffix = ""] = alias
    return `${titleWord(family)}${suffix ? ` ${suffix}` : ""}`
  }
  return norm
}

export interface BotRuntimeView {
  readonly engineId: string
  readonly engineName: string
  readonly serverModel: string
  readonly modelId: string
  readonly modelLabel: string
  readonly isDefault: boolean
  readonly modelOptions: readonly { readonly id: string; readonly label: string }[]
  readonly summary: string
  readonly title: string
}

export function resolveBotRuntime(o: {
  readonly task: Pick<TaskRow, "engine" | "model">
  readonly live?: HeadlessLive | null
  readonly observed?: SessionModelReply | null
  readonly engines: readonly PickerEngine[]
  readonly optimistic?: OptimisticModelPick | null
  readonly fallbackEngineLabel?: string
}): BotRuntimeView {
  const { task, live, observed, engines, optimistic } = o
  const engineId = live?.engine || task.engine?.id || observed?.engine || ""
  const engineRow = engines.find((e) => e.id === engineId)
  const engineName =
    engineRow?.name ??
    (engineId && engineId === task.engine?.id ? task.engine?.name : undefined) ??
    engineId ??
    o.fallbackEngineLabel ??
    ""
  const observedModel =
    observed?.model && (!observed.engine || !engineId || observed.engine === engineId) ? observed.model : ""
  const serverModel = live?.model || task.model || observedModel || ""
  const modelId =
    optimistic && optimistic.engine === engineId && optimistic.from === serverModel ? optimistic.model : serverModel
  const sourceModels: readonly { readonly id: string; readonly label?: string }[] =
    live?.models && live.models.length > 0
      ? live.models
      : observed?.models && observed.models.length > 0
        ? observed.models
        : (engineRow?.models ?? [])
  const seenIds = new Set<string>()
  const modelOptions: { readonly id: string; readonly label: string }[] = []
  for (const m of sourceModels) {
    if (!m.id || seenIds.has(m.id)) continue
    seenIds.add(m.id)
    modelOptions.push({ id: m.id, label: formatModelLabel(engineId, m.id, sourceModels) })
  }
  const modelLabel = modelId ? formatModelLabel(engineId, modelId, sourceModels) : ""
  if (modelId && !seenIds.has(modelId)) modelOptions.unshift({ id: modelId, label: modelLabel || modelId })
  const displayEngine = engineName || o.fallbackEngineLabel || ""
  const isDefault = !modelLabel
  const summary = displayEngine ? `${displayEngine} · ${modelLabel || t("bots.modelEngineDefault")}` : modelLabel
  const title =
    modelId && modelLabel && modelLabel !== modelId && displayEngine
      ? `${displayEngine} · ${modelLabel} (${modelId})`
      : summary
  return {
    engineId,
    engineName: displayEngine,
    serverModel,
    modelId,
    modelLabel,
    isDefault,
    modelOptions,
    summary,
    title,
  }
}

export function setOptimisticBotModel(key: string, pick: OptimisticModelPick | null): void {
  const cur = botModelOptimistic.get()
  if (!pick) {
    if (!(key in cur)) return
    const { [key]: _gone, ...rest } = cur
    botModelOptimistic.set(rest)
    return
  }
  botModelOptimistic.set({ ...cur, [key]: pick })
}

let enginesInFlight: Promise<void> | null = null

export function useKnownEngines(model: AppModel): readonly PickerEngine[] {
  const engines = useStore(knownEngines)
  useEffect(() => {
    if (!model.client || enginesInFlight || knownEngines.get().length > 0) return
    enginesInFlight = model.client
      .request<{ engines: PickerEngine[] }>("engines.list", { all: true })
      .then(
        (reply) => knownEngines.set(reply.engines),
        () => {},
      )
      .finally(() => {
        enginesInFlight = null
      })
  }, [model])
  return engines
}

const modelInFlight = new Map<string, Promise<void>>()

export function useBotRuntime(
  model: AppModel,
  task: TaskRow,
  tabId: string,
  fallbackEngineLabel?: string,
): BotRuntimeView & { readonly engines: readonly PickerEngine[]; readonly live: HeadlessLive | null | undefined } {
  const key = liveKey(task.id, tabId)
  const engines = useKnownEngines(model)
  const live = useStore(headlessLive)[key]
  const observed = useStore(sessionModels)[key]
  const optimistic = useStore(botModelOptimistic)[key]
  const liveModel = live?.model ?? null
  const liveEngine = live?.engine ?? null
  const liveWorking = live?.working ?? false
  const statusKind = task.rowStatus?.kind ?? null
  const taskEngine = task.engine?.id ?? null
  const taskModel = task.model ?? null

  useEffect(() => {
    if (!model.client || liveModel) return
    const reqKey = `${key}|${liveEngine ?? taskEngine ?? ""}|${taskModel ?? ""}|${statusKind ?? ""}|${liveWorking ? 1 : 0}`
    if (modelInFlight.has(reqKey)) return
    const req = model.client
      .request<SessionModelReply>("session.model" as never, { taskId: task.id, tabId })
      .then(
        (reply) => {
          if (!reply || typeof reply !== "object") return
          const prev = sessionModels.get()[key]
          if (JSON.stringify(prev) !== JSON.stringify(reply))
            sessionModels.set({ ...sessionModels.get(), [key]: reply })
        },
        () => {},
      )
      .finally(() => {
        modelInFlight.delete(reqKey)
      })
    modelInFlight.set(reqKey, req)
  }, [model, key, task.id, tabId, liveModel, liveEngine, liveWorking, statusKind, taskEngine, taskModel])

  const resolved = resolveBotRuntime({ task, live, observed, engines, optimistic, fallbackEngineLabel })
  return { ...resolved, engines, live }
}
