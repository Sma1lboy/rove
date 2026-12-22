import { protocolSpec, resolveCommandProtocol } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { DEFAULT_VENDOR, type VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import {
  assertEngineAcceptsEffort,
  assertEngineAcceptsModel,
  assertEngineAcceptsProfile,
} from "../handlers/session/handlers-engines.ts"
import type { VerbContext } from "../verbs/types.ts"

export interface EngineChoice {
  readonly command?: string
  readonly vendor?: VendorId
}

export async function engineChoice(ctx: VerbContext): Promise<EngineChoice> {
  const command = ctx.args.str("command")
  if (command) return { command, vendor: resolveCommandProtocol(command) }
  const fallback = await ctx.runtime.defaultVendor()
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
    ...(effort ? { effort } : {}),
    ...(model ? { model } : {}),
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
  const model = ctx.args.str("model")?.trim()
  if (!model) return undefined
  for (const engine of new Set(engines)) {
    assertEngineAcceptsModel(engine, model, ["api", "engine-list"])
  }
  return model
}

export function effortFor(ctx: VerbContext, engines: readonly VendorId[]): string | undefined {
  const level = ctx.args.str("effort")?.trim()
  if (!level) return undefined
  for (const engine of new Set(engines)) {
    assertEngineAcceptsEffort(engine, level, ["api", "engine-list"])
  }
  return level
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
