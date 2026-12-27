import { protocolSpec, resolveCommandProtocol } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { nearestEffort } from "@sma1lboy/rove-core/engine/core/engine-spec.ts"
import { DEFAULT_VENDOR, type VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import {
  assertDefaultEngineRunsModel,
  assertEngineAcceptsEffort,
  assertEngineAcceptsModel,
  assertEngineAcceptsProfile,
} from "../handlers/session/handlers-engines.ts"
import { ApiError, type VerbContext, helpStep } from "../verbs/types.ts"

export interface EngineChoice {
  readonly command?: string
  readonly vendor?: VendorId
}

export async function engineChoice(ctx: VerbContext): Promise<EngineChoice> {
  const command = ctx.args.str("command")
  if (command) return { command, vendor: resolveCommandProtocol(command) }
  const fallback = await ctx.runtime.defaultVendor()
  if (!ctx.args.str("agents")) assertDefaultEngineRunsModel(ctx.args, fallback ?? DEFAULT_VENDOR, "command")
  return fallback ? { command: fallback, vendor: fallback } : {}
}

export function enginePayload(
  choice: EngineChoice,
  effort?: string,
  model?: string,
  profile?: string,
): Record<string, string> {
  return {
    ...(choice.command ? { command: choice.command } : {}),
    ...(choice.vendor ? { vendor: choice.vendor } : {}),
    ...(effort === undefined ? {} : { effort }),
    ...(model === undefined ? {} : { model }),
    ...(profile ? { profile } : {}),
  }
}

export interface EngineFields {
  readonly choice: EngineChoice
  readonly effort?: string
  readonly model?: string
  readonly profile?: string
}

export function modelFor(ctx: VerbContext, engines: readonly VendorId[]): string | undefined {
  const model = ctx.args.raw("model")?.trim()
  if (!model) return model
  for (const engine of new Set(engines)) {
    assertEngineAcceptsModel(engine, model, ["api", "engine-list"])
  }
  return model
}

export function effortFor(ctx: VerbContext, engines: readonly VendorId[]): string | undefined {
  const level = ctx.args.raw("effort")?.trim()
  if (!level) return level
  for (const engine of new Set(engines)) {
    assertEngineAcceptsEffort(engine, level, ["api", "engine-list"])
  }
  return level
}

export interface EnginePins {
  readonly effort?: string
  readonly model?: string
}

function enginePairs(ctx: VerbContext, flag: string, plan: readonly VendorId[]): Map<string, string> {
  const pairs = new Map<string, string>()
  const raw = ctx.args.str(flag)?.trim()
  if (!raw) return pairs
  let depth = 0
  let part = ""
  const parts: string[] = []
  for (const ch of raw) {
    if (ch === "[") depth++
    if (ch === "]") depth = Math.max(0, depth - 1)
    if (ch === "," && depth === 0) {
      parts.push(part)
      part = ""
    } else part += ch
  }
  parts.push(part)
  for (const entry of parts) {
    const at = entry.indexOf("=")
    const engine = entry.slice(0, at).trim()
    const value = entry.slice(at + 1).trim()
    if (at < 1 || !value || !plan.includes(engine as VendorId)) {
      throw new ApiError(
        `--${flag} takes engine=value pairs for engines in this round, separated by commas — got ${JSON.stringify(entry.trim())}`,
        "BAD_FLAG",
        helpStep("add"),
      )
    }
    pairs.set(engine, value)
  }
  return pairs
}

export function roundPins(ctx: VerbContext, plan: readonly VendorId[]): Map<VendorId, EnginePins> {
  const recover = ["api", "engine-list"]
  const engines = [...new Set(plan)]
  const mixed = engines.length > 1
  const ownEfforts = enginePairs(ctx, "agent-efforts", plan)
  const ownModels = enginePairs(ctx, "agent-models", plan)
  const sharedEffort = mixed ? ctx.args.raw("effort")?.trim() : effortFor(ctx, engines)
  const unnamed = engines.filter((engine) => !ownModels.has(engine))
  const sharedModel = modelFor(ctx, unnamed)
  const pins = new Map<VendorId, EnginePins>()
  for (const engine of engines) {
    const ownEffort = ownEfforts.get(engine)
    const ownModel = ownModels.get(engine)
    if (ownEffort) assertEngineAcceptsEffort(engine, ownEffort, recover)
    if (ownModel) assertEngineAcceptsModel(engine, ownModel, recover)
    const effort = ownEffort ?? (mixed && sharedEffort ? nearestEffort(engine, sharedEffort) : sharedEffort)
    const model = ownModel ?? sharedModel
    pins.set(engine, { ...(effort === undefined ? {} : { effort }), ...(model === undefined ? {} : { model }) })
  }
  if (mixed && sharedEffort && engines.every((engine) => !nearestEffort(engine, sharedEffort))) {
    assertEngineAcceptsEffort(engines[0] as VendorId, sharedEffort, recover)
  }
  return pins
}

export function profileFor(ctx: VerbContext, engines: readonly VendorId[]): string | undefined {
  const raw = ctx.args.str("profile")
  if (raw === undefined) return undefined
  const profile = raw.trim()
  const targets = engines.length > 0 ? new Set(engines) : new Set<VendorId>([DEFAULT_VENDOR])
  let canonical = profile
  for (const engine of targets) {
    canonical = assertEngineAcceptsProfile(engine, profile, ["api", "engine-list"])
  }
  return canonical
}

export function foreignModelWarnings(engines: readonly VendorId[], model: string | undefined): string[] {
  if (!model) return []
  return [...new Set(engines)]
    .filter((engine) => protocolSpec(engine).foreignModel?.(model))
    .map(
      (engine) =>
        `engine ${engine} is unlikely to run model ${JSON.stringify(model)} — that spelling belongs to another vendor; \`engine-list\` shows ${engine}'s models`,
    )
}

export function launchedEngine(task: {
  readonly vendor?: string
  readonly command?: string
  readonly model?: string
  readonly modelEffort?: string
  readonly profile?: string
}): Record<string, string | null> {
  return {
    vendor: task.vendor ?? null,
    command: task.command ?? null,
    model: task.model ?? null,
    effort: task.modelEffort ?? null,
    ...(task.profile ? { profile: task.profile } : {}),
  }
}
