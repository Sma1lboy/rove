import { homeDir } from "@sma1lboy/rove-core/env.ts"
import { ulid } from "@sma1lboy/rove-core/orchestrator/index/ulid.ts"
import { taskCwd } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import { deriveTitleFromPrompt } from "@sma1lboy/rove-core/orchestrator/title.ts"
import { DEFAULT_VENDOR, type VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/protocol"
import { applyPostCreateFlags, deliverArmed, persistPrompt } from "./add-delivery.ts"
import {
  type EngineChoice,
  effortFor,
  engineChoice,
  enginePayload,
  foreignModelWarnings,
  launchedEngine,
  modelFor,
  profileFor,
  tierFields,
} from "./add-engine-fields.ts"
import { type Placement, placedRequest } from "./add-parent.ts"
import { dispatcherEnvPayload } from "./dispatcher.ts"
import { FANOUT_CAP, buildCountPlan, parseAgentsSpec } from "./flags.ts"
import { daemonOf } from "./handler-helpers.ts"
import type { RepoSetFields } from "./repo-set.ts"
import { ApiError, type VerbContext, helpStep } from "./types.ts"

export async function addParallel(
  ctx: VerbContext,
  repo: string,
  repoSet: RepoSetFields,
  placement: Placement,
  count: number | undefined,
  agentsSpec: string | undefined,
): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const { args } = ctx
  const prompt = args.promptText()
  if (!prompt) {
    throw new ApiError(
      "--count/--agents spawn parallel attempts of ONE prompt — pass --prompt",
      "MISSING_FLAG",
      helpStep("add"),
    )
  }
  if (args.str("branch")) {
    throw new ApiError(
      "--branch names ONE branch and cannot be shared by parallel siblings — drop it (each sibling gets its own auto branch) or spawn them one at a time",
      "BAD_FLAG",
      helpStep("add"),
    )
  }
  if (args.str("worktree-name")) {
    throw new ApiError(
      "--worktree-name names ONE directory and cannot be shared by parallel siblings — drop it (each sibling gets its own generated name) or spawn them one at a time",
      "BAD_FLAG",
      helpStep("add"),
    )
  }
  if (agentsSpec) {
    const conflict = count !== undefined ? "--count" : args.str("command") ? "--command" : null
    if (conflict) {
      throw new ApiError(
        `${conflict} conflicts with --agents, which already names each sibling's engine and how many — pass one or the other`,
        "BAD_FLAG",
        helpStep("add"),
      )
    }
  }
  const title = args.str("title") || deriveTitleFromPrompt(prompt)
  const baseRef = args.str("base-branch") ?? repoSet.primaryBaseRef

  const picked = await tierFields(ctx, prompt)
  const tier = picked.fields
  const choice = tier?.choice ?? (await engineChoice(ctx))
  const plan: VendorId[] = agentsSpec
    ? parseAgentsSpec(agentsSpec)
    : buildCountPlan(count ?? 1, choice.vendor ?? DEFAULT_VENDOR)
  if (plan.length > FANOUT_CAP) {
    throw new ApiError(
      `a parallel round of ${plan.length} exceeds the cap of ${FANOUT_CAP} — spawn in batches`,
      "BAD_FLAG",
    )
  }
  const effort = tier ? tier.effort : effortFor(ctx, plan)
  const model = tier ? tier.model : modelFor(ctx, plan)
  const profile = profileFor(ctx, plan)
  const warnings = foreignModelWarnings(plan, model)
  const groupId = ulid()

  const created: Array<{ taskId: string; vendor: VendorId; task: SerializedTask }> = []
  let createFailure: { vendor: VendorId; error: { message: string; code: string } } | null = null
  const dispatcher = args.bool("no-dispatcher") === true ? {} : await dispatcherEnvPayload(daemon)
  for (const [i, vendor] of plan.entries()) {
    const engine: EngineChoice = agentsSpec ? { command: vendor, vendor } : { ...choice, vendor }
    const payload: Record<string, unknown> = {
      repo,
      groupId,
      ...dispatcher,
      ...enginePayload(engine, effort, model, tier?.tier, profile),
    }
    if (title) payload.title = plan.length > 1 ? `${title} #${i + 1}/${plan.length}` : title
    if (baseRef) payload.baseRef = baseRef
    if (repoSet.extraRepos.length > 0) payload.extraRepos = repoSet.extraRepos
    try {
      const request = placedRequest(placement, payload)
      const res = await daemon.request<{ taskId: string; task: SerializedTask }>(request.method, request.payload)
      created.push({ taskId: res.taskId, vendor, task: res.task })
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "CREATE_FAILED"
      const message = err instanceof Error ? err.message : String(err)
      createFailure = { vendor, error: { message, code } }
      break
    }
  }

  for (const { taskId } of created) await applyPostCreateFlags(daemon, taskId, args)

  const settled = await Promise.allSettled(
    created.map(({ taskId, vendor, task }) =>
      deliverArmed(
        ctx,
        daemon,
        taskId,
        {
          id: taskId,
          worktreePath: taskCwd(task),
          kind: task.kind,
          vendor,
          command: task.command,
          modelEffort: task.modelEffort,
          model: task.model,
          ...(task.profile ? { profile: task.profile } : {}),
          repo: task.repo,
          ...(task.extraRepos?.length ? { multiRepo: true } : {}),
          newTask: true,
        },
        prompt,
      ),
    ),
  )

  const tasks: unknown[] = []
  const failures: unknown[] = []
  const persistedPrompts: Promise<unknown>[] = []
  settled.forEach((r, i) => {
    const { taskId, vendor, task } = created[i]
    if (r.status === "fulfilled" && r.value.delivered) {
      const row: Record<string, unknown> = {
        ok: true,
        taskId,
        title: task.title,
        branch: task.branch,
        vendor,
        engine: launchedEngine(task),
        started: r.value.started,
        engineReady: r.value.engineReady,
        session: r.value.session,
        ...(r.value.reason ? { reason: r.value.reason } : {}),
      }
      tasks.push(row)
      persistedPrompts.push(
        persistPrompt(daemon, taskId, prompt).then((ok) => {
          if (!ok) row.promptPersisted = false
        }),
      )
      return
    }
    const err =
      r.status === "rejected"
        ? r.reason
        : new ApiError(`prompt was not confirmed in ${taskId}'s engine`, "NOT_DELIVERED")
    const code = err instanceof ApiError ? err.code : "DELIVER_FAILED"
    const message = err instanceof Error ? err.message : String(err)
    failures.push({ ok: false, taskId, vendor, engine: launchedEngine(task), error: { message, code } })
  })

  if (createFailure) failures.push({ ok: false, vendor: createFailure.vendor, error: createFailure.error })
  await Promise.all(persistedPrompts)

  const result = {
    count: created.length,
    requested: plan.length,
    groupId,
    home: homeDir(),
    tasks,
    failures,
    ...(picked.note ? { tierAuto: picked.note } : {}),
    ...(warnings.length > 0 ? { warnings } : {}),
  }
  if (failures.length > 0) {
    throw new ApiError(`add delivered ${tasks.length}/${plan.length}`, "PARTIAL_FANOUT", result)
  }
  return result
}
