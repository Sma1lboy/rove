import { useState } from "react"
import type { EngineIconData } from "../ui/brand/engine-icon.tsx"
import { formatModelLabel } from "./model-name.ts"

export interface PickerEngine {
  readonly icon?: EngineIconData
  readonly id: string
  readonly name: string
  readonly ready?: boolean
  readonly enabled?: boolean
  readonly installed?: boolean
  readonly installable?: true
  readonly effortLevels?: readonly string[]
  readonly acceptsModel?: boolean
  readonly readsDraft?: boolean
  readonly models?: ReadonlyArray<{ readonly id: string; readonly label?: string }> | null
}

export interface PanelEngine extends PickerEngine {
  readonly bare?: boolean
  readonly gone?: boolean
  readonly note?: string
  readonly why?: string
  readonly needsModel?: boolean
}

export interface EngineSet {
  readonly engine: string
  readonly model: string
  readonly effort: string
}

export interface EnginePins {
  readonly model?: string
  readonly effort?: string
}

export interface EngineSets {
  readonly set: EngineSet
  of(id: string): EngineSet
  change(set: EngineSet): void
  keep(ids?: readonly string[]): void
}

type Saved = Record<string, EnginePins>

const SETS_KEY = "rove.web.engineSets"

function savedSets(): Saved {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(SETS_KEY) ?? "null")
    return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Saved) : {}
  } catch {
    return {}
  }
}

export function fitSet(engine: PickerEngine | undefined, want: Partial<EngineSet>): EngineSet {
  const model = typeof want.model === "string" ? want.model.trim() : ""
  const effort = typeof want.effort === "string" ? want.effort.trim() : ""
  return {
    engine: engine?.id ?? want.engine ?? "",
    model: engine && engine.acceptsModel !== false ? model : "",
    effort: engine?.effortLevels?.includes(effort) ? effort : "",
  }
}

export function rememberSet(set: EngineSet): void {
  if (!set.engine) return
  try {
    const { [set.engine]: _old, ...rest } = savedSets()
    const keep = { ...(set.model ? { model: set.model } : {}), ...(set.effort ? { effort: set.effort } : {}) }
    localStorage.setItem(SETS_KEY, JSON.stringify(set.model || set.effort ? { ...rest, [set.engine]: keep } : rest))
  } catch {}
}

export function useEngineSets(
  engines: readonly PickerEngine[],
  engineId: string,
  start?: EnginePins & { readonly engine?: string },
): EngineSets {
  const [saved] = useState(savedSets)
  const [picked, setPicked] = useState<Saved>({})
  const of = (id: string): EngineSet => {
    const begins = start && start.engine === id ? { model: start.model, effort: start.effort } : saved[id]
    return fitSet(engines.find((e) => e.id === id) ?? { id, name: id }, { ...begins, ...picked[id] })
  }
  return {
    set: of(engineId),
    of,
    change: ({ engine, model, effort }) => {
      const was = of(engine)
      const moved = { ...(model === was.model ? {} : { model }), ...(effort === was.effort ? {} : { effort }) }
      setPicked((now) => ({ ...now, [engine]: { ...now[engine], ...moved } }))
    },
    keep: (ids = [engineId]) => {
      for (const id of ids) rememberSet(of(id))
    },
  }
}

export const sameSet = (a: EngineSet, b: EngineSet): boolean =>
  a.engine === b.engine && a.model === b.model && a.effort === b.effort

export function modelLabel(engine: PickerEngine | undefined, model: string): string {
  return formatModelLabel(engine?.id ?? "", model, engine?.models ?? []) || model
}

export function setLabel(engine: PickerEngine | undefined, set: EngineSet, fallback: string): string {
  const name = engine?.name ?? fallback
  return [name, set.model ? modelLabel(engine, set.model) : "", set.effort].filter(Boolean).join(" · ")
}

export function setPins(set: EnginePins): EnginePins {
  return { ...(set.model ? { model: set.model } : {}), ...(set.effort ? { effort: set.effort } : {}) }
}
