import { inheritedPins } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import type { Automation } from "../automations/automation-contracts.ts"

export interface EngineChoice {
  vendor: string
  model?: string
}
export type EngineHold = { until: number; reason: "quota" | "startup" }
export type EngineRoute = { active: string; holds: Record<string, EngineHold> }

export function engineQueue(value: string): EngineChoice[] {
  if (!value.trim()) return []
  const seen = new Set<string>()
  return value.split(",").map((item) => {
    const [, vendor, model] = /^([\w.-]+)(?::([^\s,]+))?$/.exec(item.trim()) ?? []
    if (!vendor || seen.has(vendor)) throw new Error("expected distinct engine-list IDs with optional :model")
    seen.add(vendor)
    return { vendor, ...(model ? { model } : {}) }
  })
}

export function routineQueue(a: Automation, global?: string): EngineChoice[] {
  if (a.script || a.target) return []
  const list = engineQueue(a.engineFallback ?? global ?? "")
  if (!list.length || !a.vendor) return list
  const model = a.model ?? list.find((e) => e.vendor === a.vendor)?.model
  return [{ vendor: a.vendor, model }, ...list.filter((e) => e.vendor !== a.vendor)]
}

export function chooseEngine(
  a: Automation,
  queue: EngineChoice[],
  now: number,
  quota?: (vendor: string) => string | undefined,
) {
  const holds: EngineRoute["holds"] = {}
  for (const e of queue) {
    const held = a.engineRoute?.holds[e.vendor]
    const until = Date.parse(quota?.(e.vendor) ?? "")
    if (until > now) holds[e.vendor] = { until, reason: "quota" }
    else if (held && held.until > now) holds[e.vendor] = held
  }
  const choice = queue.find((e) => !Object.hasOwn(holds, e.vendor))
  if (!choice) return
  const previous = a.engineRoute?.active ?? queue[0]!.vendor
  const switched = previous !== choice.vendor
  const selected = {
    ...a,
    vendor: choice.vendor,
    model: choice.model,
    modelEffort: inheritedPins(a, { command: choice.vendor }).modelEffort,
  }
  return {
    selected,
    route: { active: choice.vendor, holds },
    reason: switched ? (holds[previous]?.reason ?? "recovered") : undefined,
  }
}
