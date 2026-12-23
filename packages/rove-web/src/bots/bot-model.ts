import type { HeadlessLive, HeadlessModel } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { UNKNOWN, normalizeModel } from "@sma1lboy/rove-core/usage-stats/receipt.ts"
import { useCallback, useEffect, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import type { PickerEngine } from "../new-session/engine-dialog.tsx"
import { createStore, useStore } from "../store.ts"
import { headlessLive, liveKey } from "../transcript/headless-live.ts"

export interface SessionModelReply {
  readonly engine: string | null
  readonly model: string | null
  readonly source: "live" | "configured" | "history" | "default"
  readonly models?: readonly HeadlessModel[] | null
  readonly compactWindow?: number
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

interface ClaudeModelInfo {
  readonly family: string
  readonly version: string | null
  readonly suffix: string
}

const titleWord = (word: string): string => word.slice(0, 1).toUpperCase() + word.slice(1).toLowerCase()

function parseClaudeModel(engineId: string, modelId: string): ClaudeModelInfo | null {
  if (engineId && engineId !== "claude") return null
  const norm = normalizeModel(engineId || UNKNOWN, modelId)
  if (norm === UNKNOWN) return null
  const full = CLAUDE_FAMILY.exec(norm)
  if (full) {
    const [, family = "", major = "", minor, suffix = ""] = full
    return {
      family: family.toLowerCase(),
      version: minor ? `${major}.${minor}` : major,
      suffix: suffix.toLowerCase(),
    }
  }
  const alias = CLAUDE_ALIAS.exec(norm)
  if (alias) {
    const [, family = "", suffix = ""] = alias
    return { family: family.toLowerCase(), version: null, suffix: suffix.toLowerCase() }
  }
  return null
}

function canonicalModelKey(engineId: string, modelId: string): string {
  const norm = normalizeModel(engineId || UNKNOWN, modelId)
  if (norm === UNKNOWN) return ""
  const parsed = parseClaudeModel(engineId, norm)
  if (!parsed) return norm
  return parsed.version
    ? `claude-${parsed.family}-${parsed.version}${parsed.suffix}`
    : `${parsed.family}${parsed.suffix}`
}

function modelsMatch(engineId: string, a: string, b: string): boolean {
  const ka = canonicalModelKey(engineId, a)
  const kb = canonicalModelKey(engineId, b)
  if (!ka || !kb) return false
  if (ka === kb) return true
  const pa = parseClaudeModel(engineId, a)
  const pb = parseClaudeModel(engineId, b)
  return Boolean(pa && pb && pa.family === pb.family && pa.suffix === pb.suffix && (!pa.version || !pb.version))
}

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
  const summary = displayEngine ? `${displayEngine} · ${modelLabel || t("bots.modelEngineDefault")}` : modelLabel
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
  const compactWindow = live ? (live.compactWindow ?? null) : (observed?.compactWindow ?? null)
  return { ...resolved, engines, live, compactWindow }
}

export function setObservedCompactWindow(key: string, window: number | null): void {
  const prev = sessionModels.get()[key]
  if (!prev) return
  const { compactWindow: _old, ...rest } = prev
  sessionModels.set({ ...sessionModels.get(), [key]: window ? { ...rest, compactWindow: window } : rest })
}
