import { classifyTier, readClassifierConfig } from "@sma1lboy/rove-core/engine/auto-routing-classifier.ts"
import {
  type AutoRoutingTier,
  type TierTarget,
  describeTierBlock,
  isAutoRoutingTier,
  readAutoRoutingTable,
  tierBlock,
} from "@sma1lboy/rove-core/engine/auto-routing.ts"
import { protocolSpec, resolveCommandProtocol } from "@sma1lboy/rove-core/engine/engine-presets.ts"
import { detectEngineStatus } from "@sma1lboy/rove-core/engine/engine-status.ts"
import { DEFAULT_VENDOR, type VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import {
  assertEngineAcceptsEffort,
  assertEngineAcceptsModel,
  assertEngineAcceptsProfile,
  engineListIds,
} from "./handlers-engines.ts"
import { ApiError, type VerbContext, helpStep } from "./types.ts"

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
  tier?: string,
  profile?: string,
): Record<string, string> {
  return {
    ...(choice.command ? { command: choice.command } : {}),
    ...(choice.vendor ? { vendor: choice.vendor } : {}),
    ...(effort ? { effort } : {}),
    ...(model ? { model } : {}),
    ...(tier ? { tier } : {}),
    ...(profile ? { profile } : {}),
  }
}

export interface EngineFields {
  readonly choice: EngineChoice
  readonly effort?: string
  readonly model?: string
  readonly tier?: string
  readonly profile?: string
}

export interface TierOutcome {
  readonly fields?: EngineFields
  readonly note?: string
}

async function autoTier(prompt: string | undefined): Promise<{ tier?: AutoRoutingTier; note: string }> {
  if (!prompt?.trim()) {
    throw new ApiError(
      "--tier auto classifies the first message — pass --prompt/--prompt-file, or name a tier explicitly",
      "BAD_FLAG",
      helpStep("add"),
    )
  }
  const outcome = await classifyTier(prompt, readClassifierConfig())
  if (outcome.kind === "picked") {
    const { tier, confidence } = outcome.verdict
    return { tier, note: `auto → ${tier} (confidence ${confidence.toFixed(2)})` }
  }
  const detail = outcome.detail ? `: ${outcome.detail}` : ""
  return { note: `auto → no tier (${outcome.reason}${detail})` }
}

export async function tierFields(ctx: VerbContext, prompt?: string): Promise<TierOutcome> {
  const requested = ctx.args.str("tier")?.trim()
  if (!requested) return {}
  if (requested !== "auto" && !isAutoRoutingTier(requested)) {
    throw new ApiError(
      `--tier must be one of swift, standard, deep, auto (got ${JSON.stringify(requested)})`,
      "BAD_FLAG",
      helpStep("add"),
    )
  }
  for (const flag of ["command", "model", "effort", "agents"] as const) {
    if (ctx.args.str(flag)) {
      throw new ApiError(
        `--${flag} conflicts with --tier, which already fills the engine, model and effort from the auto-routing table — pass one or the other`,
        "CONFLICTING_FLAGS",
        helpStep("add"),
      )
    }
  }
  const table = readAutoRoutingTable()
  if (!table) {
    if (requested === "auto") return { note: "auto → no tier (auto routing is not configured)" }
    throw new ApiError(
      "auto routing is not configured — a tier has no engine (autoRouting.<tier>.engine in state.json); set it in Settings → Auto routing",
      "TIER_UNAVAILABLE",
      helpStep("add"),
    )
  }
  let tier: AutoRoutingTier
  let note: string | undefined
  if (requested === "auto") {
    const picked = await autoTier(prompt)
    note = picked.note
    if (!picked.tier) return { note }
    tier = picked.tier
  } else {
    tier = requested
  }
  const target: TierTarget = table[tier]
  const status = await detectEngineStatus(target.engine)
  const block = tierBlock(target, {
    engineIds: new Set(await engineListIds()),
    binaryFound: () => status.binary.found,
    accountKind: () => status.account?.kind ?? null,
  })
  if (block) {
    if (requested === "auto") return { note: `${note} — unusable: ${describeTierBlock(block)}` }
    throw new ApiError(`tier ${tier} cannot start: ${describeTierBlock(block)}`, "TIER_UNAVAILABLE", {
      tier,
      block,
      hint: "Retarget the tier in Settings → Auto routing, or pass --command/--model/--effort by hand.",
      nextCommandArgs: ["api", "engine-list"],
    })
  }
  const vendor = resolveCommandProtocol(target.engine)
  try {
    if (target.model) assertEngineAcceptsModel(vendor, target.model, ["api", "engine-list"])
    if (target.effort) assertEngineAcceptsEffort(vendor, target.effort, ["api", "engine-list"])
  } catch (err) {
    if (requested !== "auto") throw err
    return { note: `${note} — unusable: ${err instanceof Error ? err.message : String(err)}` }
  }
  return {
    fields: { choice: { command: target.engine, vendor }, effort: target.effort, model: target.model, tier },
    ...(note ? { note } : {}),
  }
}

export async function withTierNote<T>(note: Record<string, string>, body: () => Promise<T>): Promise<T> {
  if (Object.keys(note).length === 0) return body()
  try {
    return await body()
  } catch (err) {
    if (!(err instanceof ApiError)) throw err
    throw new ApiError(err.message, err.code, { ...err.data, ...note })
  }
}

export function requireEngineForModel(ctx: VerbContext, defaultEngine?: VendorId): void {
  const model = ctx.args.str("model")?.trim()
  if (!model) return
  if (ctx.args.str("command")?.trim() || ctx.args.str("agents")?.trim()) return
  const resolved = defaultEngine ?? DEFAULT_VENDOR
  throw new ApiError(
    `--model ${JSON.stringify(model)} requires an explicit engine — pass --command <engine> (or --agents) so a model pin never launches on the repo default (${resolved})`,
    "MISSING_FLAG",
    {
      model,
      defaultEngine: resolved,
      hint: `Pick the engine before the model, e.g. \`--command <engine> --model ${model}\`; \`engine-list\` lists available engines and their models.`,
      nextCommandArgs: ["api", "engine-list"],
    },
  )
}

export function modelFor(ctx: VerbContext, engines: readonly VendorId[]): string | undefined {
  const model = ctx.args.str("model")?.trim()
  if (!model) return undefined
  requireEngineForModel(ctx, engines[0])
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
