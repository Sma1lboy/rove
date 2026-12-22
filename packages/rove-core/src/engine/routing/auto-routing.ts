import { getPersistedString } from "@sma1lboy/rove-core/state/repos/repos.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { protocolSpec } from "../core/engine-presets.ts"

export const AUTO_ROUTING_TIERS = ["swift", "standard", "deep"] as const
export type AutoRoutingTier = (typeof AUTO_ROUTING_TIERS)[number]

export function isAutoRoutingTier(value: string | undefined): value is AutoRoutingTier {
  return (AUTO_ROUTING_TIERS as readonly string[]).includes(value ?? "")
}

export interface TierTarget {
  readonly engine: VendorId
  readonly model?: string
  readonly effort?: string
}

export type AutoRoutingTable = Readonly<Record<AutoRoutingTier, TierTarget>>

export const DEFAULT_AUTO_ROUTING: AutoRoutingTable = {
  swift: { engine: "claude", model: "sonnet" },
  standard: { engine: "claude", model: "opus" },
  deep: { engine: "claude", model: "fable" },
}

export type TierField = "engine" | "model" | "effort"

export function autoRoutingKey(tier: AutoRoutingTier, field: TierField): string {
  return `autoRouting.${tier}.${field}`
}

type Getter = (key: string) => unknown

function stringAt(get: Getter, key: string): string | undefined {
  const raw = get(key)
  return typeof raw === "string" ? raw : undefined
}

export function readAutoRoutingTable(get: Getter = getPersistedString): AutoRoutingTable | null {
  const table: Partial<Record<AutoRoutingTier, TierTarget>> = {}
  for (const tier of AUTO_ROUTING_TIERS) {
    const base = DEFAULT_AUTO_ROUTING[tier]
    const engine = stringAt(get, autoRoutingKey(tier, "engine"))
    if (engine !== undefined && !engine.trim()) return null
    const model = stringAt(get, autoRoutingKey(tier, "model"))
    const effort = stringAt(get, autoRoutingKey(tier, "effort"))
    const resolvedModel = model === undefined ? base.model : model.trim() || undefined
    const resolvedEffort = effort === undefined ? base.effort : effort.trim() || undefined
    table[tier] = {
      engine: engine?.trim() || base.engine,
      ...(resolvedModel ? { model: resolvedModel } : {}),
      ...(resolvedEffort ? { effort: resolvedEffort } : {}),
    }
  }
  return table as AutoRoutingTable
}

export type TierBlock =
  | { readonly kind: "engine"; readonly engine: string }
  | { readonly kind: "installed"; readonly engine: string }
  | { readonly kind: "account"; readonly engine: string }
  | { readonly kind: "model"; readonly engine: string; readonly model: string }
  | { readonly kind: "effort"; readonly engine: string; readonly effort: string; readonly levels: readonly string[] }

export interface TierGateDeps {
  readonly engineIds: ReadonlySet<string>
  readonly binaryFound?: (engine: VendorId) => boolean | null | undefined
  readonly accountKind: (engine: VendorId) => string | null
}

export function tierBlock(target: TierTarget, deps: TierGateDeps): TierBlock | null {
  const { engine } = target
  if (!deps.engineIds.has(engine)) return { kind: "engine", engine }
  if (deps.binaryFound?.(engine) === false) return { kind: "installed", engine }
  if (deps.accountKind(engine) === "none") return { kind: "account", engine }
  const entry = protocolSpec(engine)
  if (target.model && !entry.modelArgv) return { kind: "model", engine, model: target.model }
  if (target.effort) {
    const levels = entry.effortLevels ?? []
    if (!levels.includes(target.effort)) return { kind: "effort", engine, effort: target.effort, levels }
  }
  return null
}

export function describeTierBlock(block: TierBlock): string {
  switch (block.kind) {
    case "engine":
      return `engine ${block.engine} is not one engine-list names`
    case "installed":
      return `engine ${block.engine} is not installed`
    case "account":
      return `engine ${block.engine} is not logged in`
    case "model":
      return `engine ${block.engine} declares no model flag, so model ${JSON.stringify(block.model)} cannot be passed`
    case "effort":
      return block.levels.length === 0
        ? `engine ${block.engine} declares no reasoning effort levels`
        : `engine ${block.engine} does not accept effort ${JSON.stringify(block.effort)} — it declares ${block.levels.join(", ")}`
  }
}
