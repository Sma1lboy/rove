import type { HeadlessLive, HeadlessModel } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { useCallback, useEffect, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import type { EnginePins, PickerEngine } from "../engine-pick/engine-set.ts"
import {
  type ClaudeModelInfo,
  canonicalModelKey,
  formatModelLabel,
  modelsMatch,
  parseClaudeModel,
} from "../engine-pick/model-name.ts"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { createStore, useStore } from "../store.ts"
import { headlessLive, liveKey } from "../transcript/headless-live.ts"

export interface SessionModelReply {
  readonly engine: string | null
  readonly model: string | null
  readonly source: "live" | "configured" | "history" | "default"
  readonly models?: readonly HeadlessModel[] | null
  readonly compactWindow?: number
  readonly pinned?: string
  readonly effort?: string
  readonly next?: EnginePins
  readonly nextLetsPass?: boolean
}

export interface OptimisticModelPick {
  readonly engine: string
  readonly from: string
  readonly model: string
}

export const knownEngines = createStore<readonly PickerEngine[]>([])
export const sessionModels = createStore<Readonly<Record<string, SessionModelReply>>>({})
export const botModelOptimistic = createStore<Readonly<Record<string, OptimisticModelPick>>>({})

export interface BotRuntimeView {
  readonly engineId: string
  readonly engineName: string
  readonly serverModel: string
  readonly modelId: string
  readonly selectedModelId: string
  readonly modelLabel: string
  readonly isDefault: boolean
  readonly modelOptions: readonly { readonly id: string; readonly label: string }[]
  readonly summary: string
  readonly compactSummary: string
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
  const entries: { readonly id: string; readonly label: string; readonly parsed: ClaudeModelInfo | null }[] = []
  for (const m of sourceModels) {
    if (!m.id || !canonicalModelKey(engineId, m.id)) continue
    const parsed = parseClaudeModel(engineId, m.id)
    const entry = { id: m.id, label: formatModelLabel(engineId, m.id, sourceModels), parsed }
    const hit = entries.findIndex((existing) => modelsMatch(engineId, existing.id, m.id))
    if (hit >= 0) {
      if (!entries[hit]?.parsed?.version && parsed?.version) entries[hit] = entry
      continue
    }
    entries.push(entry)
  }
  const modelLabel = modelId ? formatModelLabel(engineId, modelId, sourceModels) : ""
  const modelKey = modelId ? canonicalModelKey(engineId, modelId) : ""
  let selectedModelId = ""
  if (modelId && modelKey) {
    const exact = entries.find((e) => canonicalModelKey(engineId, e.id) === modelKey)
    const match = exact ?? entries.find((e) => modelsMatch(engineId, e.id, modelId))
    if (match) {
      selectedModelId = match.id
    } else {
      entries.unshift({ id: modelId, label: modelLabel || modelId, parsed: parseClaudeModel(engineId, modelId) })
      selectedModelId = modelId
    }
  }
  const modelOptions = entries.map(({ id, label }) => ({ id, label }))
  const displayEngine = engineName || o.fallbackEngineLabel || ""
  const isDefault = !modelLabel
  const summary = displayEngine ? `${displayEngine} · ${modelLabel || t("enginePick.default")}` : modelLabel
  const compactSummary = modelLabel || displayEngine
  const title =
    modelId && modelLabel && modelLabel !== modelId && displayEngine
      ? `${displayEngine} · ${modelLabel} (${modelId})`
      : summary
  return {
    engineId,
    engineName: displayEngine,
    serverModel,
    modelId,
    selectedModelId,
    modelLabel,
    isDefault,
    modelOptions,
    summary,
    compactSummary,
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

export function pickBotModel(
  model: AppModel,
  at: { readonly taskId: string; readonly tabId: string },
  runtime: Pick<BotRuntimeView, "engineId" | "serverModel">,
  id: string,
): Promise<void> {
  const key = liveKey(at.taskId, at.tabId)
  setOptimisticBotModel(key, { engine: runtime.engineId, from: runtime.serverModel, model: id })
  /* act-ok: 1 model choice is optimistic */
  return model.client.request("bots.setModel" as never, { ...at, model: id }).then(
    () => {},
    (err) => {
      setOptimisticBotModel(key, null)
      throw err
    },
  )
}

let enginesInFlight: Promise<void> | null = null

export const MAGPIE_ENGINE = "rove.magpie"

export interface MagpieOffer {
  readonly ready: boolean
  readonly reason?: "off" | "down" | "refused"
  readonly models?: readonly { readonly id: string; readonly label?: string }[]
  readonly icon?: PickerEngine["icon"]
}

interface BotEngines {
  readonly engines: readonly string[]
  readonly defaultEngine?: string
  readonly magpie?: MagpieOffer
  readonly effortLevels?: Readonly<Record<string, readonly string[]>>
}

export const magpieOffer = createStore<MagpieOffer | null>(null)

export function magpieEngineRow(offer: MagpieOffer): PickerEngine {
  return {
    id: MAGPIE_ENGINE,
    name: "Magpie",
    ready: offer.ready,
    models: offer.models ?? [],
    ...(offer.icon ? { icon: offer.icon } : {}),
  }
}

export function useBotEngines(model: AppModel) {
  const [offered, setOffered] = useState<BotEngines>({ engines: [] })
  const load = useCallback(() => {
    let on = true
    model.client?.request<BotEngines>("bots.engines").then(
      (reply) => {
        if (!on) return
        setOffered(reply)
        magpieOffer.set(reply.magpie ?? null)
      },
      () => {},
    )
    return () => {
      on = false
    }
  }, [model])
  useEffect(() => load(), [load])
  return { ...offered, reload: load }
}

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
const modelAsked = new Map<string, number>()

export function loadSessionModel(model: AppModel, taskId: string, tabId: string, stamp = ""): Promise<void> {
  const key = liveKey(taskId, tabId)
  const reqKey = `${key}|${stamp}`
  const going = modelInFlight.get(reqKey)
  if (going || !model.client) return going ?? Promise.resolve()
  const asked = (modelAsked.get(key) ?? 0) + 1
  modelAsked.set(key, asked)
  const req = model.client
    .request<SessionModelReply>("session.model" as never, { taskId, tabId })
    .then(
      (reply) => {
        if (!reply || typeof reply !== "object" || modelAsked.get(key) !== asked) return
        const prev = sessionModels.get()[key]
        if (JSON.stringify(prev) !== JSON.stringify(reply)) sessionModels.set({ ...sessionModels.get(), [key]: reply })
      },
      () => {},
    )
    .finally(() => {
      modelInFlight.delete(reqKey)
    })
  modelInFlight.set(reqKey, req)
  return req
}

export function useSessionModel(model: AppModel, taskId: string, tabId: string, stamp: string, skip = false) {
  useEffect(() => {
    if (!skip) void loadSessionModel(model, taskId, tabId, stamp)
  }, [model, taskId, tabId, stamp, skip])
  return useStore(sessionModels)[liveKey(taskId, tabId)]
}

export function useBotRuntime(
  model: AppModel,
  task: TaskRow,
  tabId: string,
  fallbackEngineLabel?: string,
): BotRuntimeView & {
  readonly engines: readonly PickerEngine[]
  readonly live: HeadlessLive | null | undefined
  readonly compactWindow: number | null
} {
  const key = liveKey(task.id, tabId)
  const known = useKnownEngines(model)
  const magpie = useStore(magpieOffer)
  const engines = magpie ? [...known.filter((e) => e.id !== MAGPIE_ENGINE), magpieEngineRow(magpie)] : known
  const live = useStore(headlessLive)[key]
  const observed = useStore(sessionModels)[key]
  const optimistic = useStore(botModelOptimistic)[key]
  const liveModel = live?.model ?? null
  const liveEngine = live?.engine ?? null
  const liveWorking = live?.working ?? false
  const statusKind = task.rowStatus?.kind ?? null
  const taskEngine = task.engine?.id ?? null
  const taskModel = task.model ?? null

  const stamp = `${liveEngine ?? taskEngine ?? ""}|${taskModel ?? ""}|${statusKind ?? ""}|${liveWorking ? 1 : 0}`
  useSessionModel(model, task.id, tabId, stamp, !!liveModel)

  const resolved = resolveBotRuntime({ task, live, observed, engines, optimistic, fallbackEngineLabel })
  const compactWindow = live ? (live.compactWindow ?? null) : (observed?.compactWindow ?? null)
  return { ...resolved, engines, live, compactWindow }
}

export function setObservedCompactWindow(key: string, window: number | null): void {
  const live = headlessLive.get()[key]
  if (live) headlessLive.set({ ...headlessLive.get(), [key]: { ...live, compactWindow: window } })
  const prev = sessionModels.get()[key]
  if (!prev) return
  const { compactWindow: _old, ...rest } = prev
  sessionModels.set({ ...sessionModels.get(), [key]: window ? { ...rest, compactWindow: window } : rest })
}
