import { type DaemonRpc, taskRows } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { homeDir } from "@sma1lboy/rove-core/env.ts"
import { ulid } from "@sma1lboy/rove-core/orchestrator/index/ulid.ts"
import { deriveTitleFromPrompt } from "@sma1lboy/rove-core/orchestrator/title.ts"
import { DEFAULT_VENDOR, type VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { daemonOf, promptTargetOf } from "../handlers/handler-helpers.ts"
import type { RepoSetFields } from "../review/repo-set.ts"
import { dispatcherEnvPayload } from "../runtime/dispatcher.ts"
import { FANOUT_CAP, buildCountPlan, parseAgentsSpec } from "../verbs/flags.ts"
import { ApiError, type VerbContext, helpStep } from "../verbs/types.ts"
import { applyPostCreateFlags, deliverArmed, persistPrompt } from "./add-delivery.ts"
import {
  type EngineChoice,
  type EnginePins,
  engineChoice,
  enginePayload,
  foreignModelWarnings,
  launchedEngine,
  profileFor,
  roundPins,
} from "./add-engine-fields.ts"
import { type Placement, addWarnings, placedRequest } from "./add-parent.ts"

interface CreatedSibling {
  readonly taskId: string
  readonly vendor: VendorId
  readonly task: SerializedTask
}

interface CreateFailure {
  readonly vendor: VendorId
  readonly error: { readonly message: string; readonly code: string }
}

function validateParallelFlags(ctx: VerbContext, count: number | undefined, agentsSpec: string | undefined): string {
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
  return prompt
}

async function createParallelTasks(
  daemon: DaemonRpc,
  plan: readonly VendorId[],
  opts: {
    readonly repo: string
    readonly groupId: string
    readonly ids: readonly string[]
    readonly title: string
    readonly baseRef: string | undefined
    readonly repoSet: RepoSetFields
    readonly placement: Placement
    readonly agentsSpec: string | undefined
    readonly choice: EngineChoice
    readonly pins: ReadonlyMap<VendorId, EnginePins>
    readonly profile: string | undefined
    readonly dispatcher: Record<string, unknown>
  },
): Promise<{ created: CreatedSibling[]; createFailure: CreateFailure | null }> {
  const created: CreatedSibling[] = []
  let createFailure: CreateFailure | null = null
  for (const [i, vendor] of plan.entries()) {
    const engine: EngineChoice = opts.agentsSpec ? { command: vendor, vendor } : { ...opts.choice, vendor }
    const payload: Record<string, unknown> = {
      repo: opts.repo,
      groupId: opts.groupId,
      ...(opts.ids[i] ? { id: opts.ids[i] } : {}),
      ...opts.dispatcher,
      ...enginePayload(engine, opts.pins.get(vendor)?.effort, opts.pins.get(vendor)?.model, opts.profile),
    }
    if (opts.title) payload.title = plan.length > 1 ? `${opts.title} #${i + 1}/${plan.length}` : opts.title
    if (opts.baseRef) payload.baseRef = opts.baseRef
    if (opts.repoSet.extraRepos.length > 0) payload.extraRepos = opts.repoSet.extraRepos
    try {
      const request = placedRequest(opts.placement, payload)
      const res = await daemon.request<{ taskId: string; task: SerializedTask }>(request.method, request.payload)
      created.push({ taskId: res.taskId, vendor, task: res.task })
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "CREATE_FAILED"
      const message = err instanceof Error ? err.message : String(err)
      createFailure = { vendor, error: { message, code } }
      break
    }
  }
  return { created, createFailure }
}

async function collectParallelOutcomes(
  daemon: DaemonRpc,
  created: readonly CreatedSibling[],
  settled: readonly PromiseSettledResult<Awaited<ReturnType<typeof deliverArmed>>>[],
  prompt: string,
  createFailure: CreateFailure | null,
): Promise<{ tasks: unknown[]; failures: unknown[] }> {
  const tasks: unknown[] = []
  const failures: unknown[] = []
  const persistedPrompts: Promise<unknown>[] = []
  const cut = new Map((await taskRows(daemon, ["id", "branch"]).catch(() => [])).map((row) => [row.id, row.branch]))
  settled.forEach((r, i) => {
    const { taskId, vendor, task } = created[i]!
    if (r.status === "fulfilled" && r.value.delivered) {
      const row: Record<string, unknown> = {
        ok: true,
        taskId,
        title: task.title,
        branch: cut.get(taskId) ?? task.branch,
        vendor,
        engine: launchedEngine(task),
        ...(task.model ? { model: task.model } : {}),
        ...(task.modelEffort ? { effort: task.modelEffort } : {}),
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
  return { tasks, failures }
}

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
  const prompt = validateParallelFlags(ctx, count, agentsSpec)
  const title = args.str("title") || deriveTitleFromPrompt(prompt)
  const baseRef = args.str("base-branch") ?? repoSet.primaryBaseRef

  const choice = await engineChoice(ctx)
  const plan: VendorId[] = agentsSpec
    ? parseAgentsSpec(agentsSpec)
    : buildCountPlan(count ?? 1, choice.vendor ?? DEFAULT_VENDOR)
  if (plan.length > FANOUT_CAP) {
    throw new ApiError(
      `a parallel round of ${plan.length} exceeds the cap of ${FANOUT_CAP} — spawn in batches`,
      "BAD_FLAG",
    )
  }
  const pins = roundPins(ctx, plan)
  const profile = profileFor(ctx, plan)
  const warnings = [...pins].flatMap(([engine, pin]) => foreignModelWarnings([engine], pin.model))
  const ids = args.str("id")?.split(",") ?? []
  if (ids.length > 0 && ids.length !== plan.length) {
    throw new ApiError(`--id names ${ids.length} tasks and this round has ${plan.length}`, "BAD_FLAG", helpStep("add"))
  }
  const groupId = ids[0] ?? ulid()

  const dispatcher = args.bool("no-dispatcher") === true ? {} : await dispatcherEnvPayload(daemon)
  const { created, createFailure } = await createParallelTasks(daemon, plan, {
    repo,
    groupId,
    ids,
    title,
    baseRef,
    repoSet,
    placement,
    agentsSpec,
    choice,
    pins,
    profile,
    dispatcher,
  })

  for (const { taskId } of created) await applyPostCreateFlags(daemon, taskId, args)

  const settled = await Promise.allSettled(
    created.map(({ taskId, vendor, task }) =>
      deliverArmed(
        ctx,
        daemon,
        taskId,
        promptTargetOf(task, { vendor, multiRepo: Boolean(task.extraRepos?.length), newTask: true }),
        prompt,
      ),
    ),
  )

  const { tasks, failures } = await collectParallelOutcomes(daemon, created, settled, prompt, createFailure)

  const result = {
    count: created.length,
    requested: plan.length,
    groupId,
    home: homeDir(),
    tasks,
    failures,
    ...addWarnings(ctx, placement.kind !== "top", warnings),
  }
  if (failures.length > 0) {
    throw new ApiError(`add delivered ${tasks.length}/${plan.length}`, "PARTIAL_FANOUT", result)
  }
  return result
}
