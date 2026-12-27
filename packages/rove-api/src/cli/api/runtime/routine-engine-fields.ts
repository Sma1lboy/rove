import { DEFAULT_TASK_VENDOR } from "@sma1lboy/rove-core/types/task.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { Automation } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import { daemonOf } from "../handlers/handler-helpers.ts"
import {
  assertDefaultEngineRunsModel,
  assertEngineAcceptsEffort,
  assertEngineAcceptsModel,
  taskEngine,
} from "../handlers/session/handlers-engines.ts"
import type { VerbContext } from "../verbs/types.ts"

type RoutineRow = Pick<Automation, "id" | "persistentSession" | "repo" | "vendor" | "model" | "modelEffort">

const RECOVER = ["api", "engine-list"] as const

export async function routineRunEngine(
  ctx: VerbContext,
  repo: string | undefined,
  vendor: VendorId | undefined,
): Promise<VendorId> {
  return vendor ?? (repo ? await ctx.runtime.defaultVendor() : undefined) ?? DEFAULT_TASK_VENDOR
}

async function pinnedEngine(
  ctx: VerbContext,
  repo: string | undefined,
  vendor: VendorId | undefined,
  model?: string,
  effort?: string,
): Promise<VendorId> {
  const engine = await routineRunEngine(ctx, repo, vendor)
  if (!vendor) assertDefaultEngineRunsModel(ctx.args, engine, "vendor")
  const protocol = taskEngine({ vendor: engine })
  if (model) assertEngineAcceptsModel(protocol, model, RECOVER)
  if (effort) assertEngineAcceptsEffort(protocol, effort, RECOVER)
  return engine
}

export async function createEngineFields(ctx: VerbContext, repo: string | undefined): Promise<Record<string, string>> {
  const vendor = ctx.args.vendor()
  const model = ctx.args.str("model")?.trim()
  const effort = ctx.args.str("effort")?.trim()
  if (!model && !effort) return vendor ? { vendor } : {}
  return {
    vendor: await pinnedEngine(ctx, repo, vendor, model, effort),
    ...(model ? { model } : {}),
    ...(effort ? { effort } : {}),
  }
}

export async function updateEngineFields(ctx: VerbContext, id: string): Promise<Record<string, string | null>> {
  const hasVendor = ctx.args.present("vendor")
  const hasModel = ctx.args.present("model")
  const hasEffort = ctx.args.present("effort")
  if (!hasVendor && !hasModel && !hasEffort) return {}
  const vendor = ctx.args.vendor()
  const model = ctx.args.str("model")?.trim() || undefined
  const effort = ctx.args.str("effort")?.trim() || undefined
  const fields: Record<string, string | null> = {
    ...(hasVendor ? { vendor: vendor ?? null } : {}),
    ...(hasModel ? { model: model ?? null } : {}),
    ...(hasEffort ? { effort: effort ?? null } : {}),
  }
  const { automations } = await daemonOf(ctx).request<{ automations: RoutineRow[] }>("automation.list", {})
  const routine = automations.find((a) => a.id === id)
  if (!routine) return fields
  const switching = routine.persistentSession && hasVendor && vendor !== routine.vendor
  const nextModel = hasModel || switching ? model : routine.model
  const nextEffort = hasEffort || switching ? effort : routine.modelEffort
  if (!nextModel && !nextEffort) return fields
  const nextVendor = hasVendor ? vendor : routine.vendor
  const engine = await pinnedEngine(ctx, routine.repo, nextVendor, nextModel, nextEffort)
  return engine === routine.vendor && !hasVendor ? fields : { ...fields, vendor: engine }
}
