import type { DaemonRpc } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { homeDir } from "@sma1lboy/rove-core/env.ts"
import { isDiskFull } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { type CodePlace, codeThere } from "@sma1lboy/rove-core/machines/code-there.ts"
import { deriveTitleFromPrompt } from "@sma1lboy/rove-core/orchestrator/title.ts"
import { DEFAULT_VENDOR } from "@sma1lboy/rove-core/types/vendor.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { pathWithin } from "@sma1lboy/rove-daemon/path-identity.ts"
import { applyPostCreateFlags, deliverArmed, persistPrompt } from "../../add/add-delivery.ts"
import { addInPlainFolder, isDirectory } from "../../add/add-dir-session.ts"
import {
  type EngineFields,
  effortFor,
  engineChoice,
  enginePayload,
  foreignModelWarnings,
  launchedEngine,
  modelFor,
  profileFor,
} from "../../add/add-engine-fields.ts"
import { addParallel } from "../../add/add-parallel.ts"
import {
  type Placement,
  addWarnings,
  parentFlags,
  placeAdd,
  placedRequest,
  resolveAddParent,
} from "../../add/add-parent.ts"
import { addOnMachine } from "../../add/add-remote-workspace.ts"
import { addInSandbox } from "../../add/add-sandbox.ts"
import { failSharedChild, ownConversation, withFirstConversationLock } from "../../add/shared-child.ts"
import { type RepoSetFields, resolveRepoFlag, resolveRepoSet } from "../../review/repo-set.ts"
import { dispatcherEnvPayload, withPeerProvenance } from "../../runtime/dispatcher.ts"
import { handoffBrief } from "../../tabs/handoff-brief.ts"
import { ApiError, type PromptTarget, type VerbContext, helpStep } from "../../verbs/types.ts"
import { daemonOf, promptTargetOf } from "../handler-helpers.ts"

export async function add(ctx: VerbContext): Promise<unknown> {
  const { args, runtime } = ctx
  const workspaceOn = args.str("workspace-on")
  if (args.str("sandbox")) return addInSandbox(ctx)
  if (workspaceOn) return addOnMachine(ctx, workspaceOn)
  const daemon = daemonOf(ctx)
  const flags = parentFlags(ctx)
  const handoffFrom = args.str("handoff-from")
  if (handoffFrom && !flags.noWorktree) {
    throw new ApiError(
      "--handoff-from continues the parent's conversation in the parent's directory; pass --no-worktree with it",
      "BAD_FLAG",
      helpStep("add"),
    )
  }
  const refs = args.list("repo")
  const fork = await resolveFork(ctx)
  if (fork?.code) return addOnMachine(ctx, fork.code.machine, { fork: fork.code.taskId })
  const inherited = flags.takesParentRepo ? await resolveAddParent(ctx, daemon, flags, undefined) : null
  const requestedRepo = inherited ? inherited.repo : fork ? fork.repo : await resolveRepoFlag(ctx, refs[0] ?? "")
  const repo = inherited ? inherited.repo : await runtime.resolveRepoRoot(requestedRepo)
  if (!inherited && !(await runtime.isUsableRepo(repo))) {
    if (!fork && isDirectory(repo)) return addInPlainFolder(ctx, repo, flags)
    throw new ApiError(
      `--repo ${repo} is neither a git repository nor a directory on this machine — point --repo at a checkout, or at a folder to run a session in`,
      "NOT_A_REPO",
      helpStep("add"),
    )
  }
  const count = args.int("count")
  const agentsSpec = args.str("agents")
  const parallel = count !== undefined || agentsSpec !== undefined
  if (args.bool("start") && (parallel || args.promptText() || handoffFrom)) {
    throw new ApiError(
      "--start boots one idle engine without a first message: it conflicts with --prompt/--prompt-file and --handoff-from (which already start the engine) and with --count/--agents",
      "CONFLICTING_FLAGS",
      helpStep("add"),
    )
  }
  if (parallel && args.str("group-id") !== undefined) {
    throw new ApiError(
      "--count/--agents make a group of their own: they conflict with --group-id",
      "CONFLICTING_FLAGS",
      helpStep("add"),
    )
  }
  const worktreeOnly = args.bool("worktree-only") === true
  if (worktreeOnly && (parallel || args.promptText() || args.bool("start") || args.bool("no-worktree"))) {
    throw new ApiError(
      "--worktree-only cuts a checkout and starts no engine: it conflicts with --prompt/--prompt-file, --start, --count/--agents and --no-worktree",
      "CONFLICTING_FLAGS",
      helpStep("add"),
    )
  }
  if (!parallel && !args.promptText() && !args.bool("start") && !worktreeOnly && !handoffFrom) {
    throw new ApiError(
      "add would create a task with no agent: pass --prompt/--prompt-file for work, --start for an idle engine to type into, or --worktree-only for a checkout that is not a session",
      "EMPTY_SESSION",
      helpStep("add"),
    )
  }
  const branch = parallel ? undefined : args.str("branch")
  if (branch && !(await runtime.isValidBranchName(branch))) {
    throw new ApiError(
      `--branch ${JSON.stringify(branch)} is not a valid git branch name (no spaces, no leading "-", no "..", "~^:?*[\\", no trailing ".lock") — see \`git check-ref-format --branch\``,
      "INVALID_BRANCH",
      helpStep("add"),
    )
  }
  const resolvedFrom = pathWithin(repo, requestedRepo) ? { repoResolvedFrom: requestedRepo } : undefined
  const repoSet: RepoSetFields = inherited ? { extraRepos: [] } : await resolveRepoSet(ctx, repo, refs.slice(1))
  const workspace = args.str("workspace")
  if (workspace && (parallel || fork || repoSet.extraRepos.length > 0)) {
    throw new ApiError(
      "--workspace takes one task in one repo: it conflicts with --fork, --count, --agents, --no-worktree, --isolate-in and extra repos",
      "CONFLICTING_FLAGS",
      helpStep("add"),
    )
  }
  const parent = inherited ?? (await resolveAddParent(ctx, daemon, flags, repo))
  const placement = await placeAdd(ctx, parent, flags, {
    repo,
    fork: fork !== undefined,
    baseRef: args.str("base-branch") ?? repoSet.primaryBaseRef,
    multiRepo: repoSet.extraRepos.length > 0,
    ownWorkspace: workspace !== undefined,
  })
  if (args.str("id") && (placement.kind === "shared" || placement.kind === "cut")) {
    throw new ApiError(
      "--id names a task of its own: it conflicts with a child that shares or is cut from its parent",
      "CONFLICTING_FLAGS",
      helpStep("add"),
    )
  }
  const result = await (placement.kind === "shared"
    ? withFirstConversationLock(placement.parentId, () => addOne(ctx, repo, repoSet, placement, parent))
    : parallel
      ? addParallel(ctx, repo, repoSet, placement, count, agentsSpec)
      : addOne(ctx, repo, repoSet, placement, parent))
  return resolvedFrom && result && typeof result === "object" ? { ...result, ...resolvedFrom } : result
}

const FORK_EXCLUSIVE = ["repo", "base-branch", "base-for", "count", "agents"] as const

async function resolveFork(ctx: VerbContext): Promise<{ taskId: string; repo: string; code?: CodePlace } | undefined> {
  const taskId = ctx.args.str("fork")
  if (!taskId) return undefined
  const clash = FORK_EXCLUSIVE.find((flag) => ctx.args.str(flag) !== undefined)
  if (clash) {
    throw new ApiError(
      `--fork and --${clash} conflict — a fork is a sibling in the parent's repo, starting at the parent's HEAD`,
      "CONFLICTING_FLAGS",
      helpStep("add"),
    )
  }
  const { task } = await daemonOf(ctx).request<{ task: SerializedTask }>("task.get", { taskId })
  const code = codeThere(task)
  return { taskId, repo: task.repo, ...(code ? { code } : {}) }
}

async function typedEngineFields(ctx: VerbContext, repo: string): Promise<EngineFields> {
  const choice = await engineChoice(ctx)
  const engines = choice.vendor ? [choice.vendor] : []
  return { choice, effort: effortFor(ctx, engines), model: modelFor(ctx, engines), profile: profileFor(ctx, engines) }
}

const deliveryTarget = (task: SerializedTask, newTask = false): PromptTarget =>
  promptTargetOf(task, { multiRepo: Boolean(task.extraRepos?.length || task.sharesWorkspaceOf), newTask })

const CREATE_ONLY_ENGINE_FLAGS = ["effort", "model", "profile"] as const

async function parentOwnConversation(
  ctx: VerbContext,
  placement: Placement,
  parent: SerializedTask | null,
  title: string,
): Promise<SerializedTask | null> {
  if (placement.kind !== "shared" || !parent) return null
  const own = await ownConversation(daemonOf(ctx), ctx.runtime, parent, ctx.args.str("command"), title)
  if (!own) return null
  const clash = CREATE_ONLY_ENGINE_FLAGS.find((flag) => ctx.args.str(flag) !== undefined)
  if (clash) {
    throw new ApiError(
      `task ${parent.id} has no conversation yet, so this one runs in the task itself and --${clash} cannot be set here — set it with \`update\` first`,
      "CONFLICTING_FLAGS",
      helpStep("add"),
    )
  }
  return own
}

async function buildAddPayload(
  ctx: VerbContext,
  daemon: DaemonRpc,
  repo: string,
  repoSet: RepoSetFields,
  prompt: string | undefined,
  replies: boolean,
): Promise<{
  payload: Record<string, unknown>
  title: string
  warnings: readonly string[]
}> {
  const { args } = ctx
  const fields = await typedEngineFields(ctx, repo)
  const warnings = foreignModelWarnings([fields.choice.vendor ?? DEFAULT_VENDOR], fields.model)
  const payload: Record<string, unknown> = {
    repo,
    ...(replies ? await dispatcherEnvPayload(daemon) : {}),
    ...enginePayload(fields.choice, fields.effort, fields.model, fields.profile),
  }
  const fork = args.str("fork")
  const title = args.str("title") || (prompt && !fork ? deriveTitleFromPrompt(prompt) : "")
  if (title) payload.title = title
  if (args.bool("worktree-only")) payload.worktreeOnly = true
  if (payload.worktreeOnly && ctx.caller.forwarded && ctx.caller.from?.startsWith("relay:")) {
    payload.worktreeRoot = "projects"
  }
  const id = args.str("id")
  if (id) payload.id = id
  const groupId = args.str("group-id")
  if (groupId) payload.groupId = groupId
  const branch = args.str("branch")
  if (branch) payload.branch = branch
  const baseRef = args.str("base-branch") ?? repoSet.primaryBaseRef
  if (baseRef) payload.baseRef = baseRef
  if (fork) payload.forkFrom = fork
  const workspace = args.str("workspace")
  if (workspace) payload.workspace = workspace
  if (repoSet.extraRepos.length > 0) payload.extraRepos = repoSet.extraRepos
  const worktreeName = args.str("worktree-name")
  if (worktreeName) payload.worktreeName = worktreeName
  return { payload, title, warnings }
}

async function finishUnpromptedAdd(
  ctx: VerbContext,
  daemon: DaemonRpc,
  taskId: string,
  task: SerializedTask,
  placed: Record<string, unknown>,
  warned: { readonly warnings?: readonly string[] },
): Promise<unknown> {
  if (ctx.args.bool("worktree-only")) {
    await daemon.request("task.worktreeOnly", { taskId, on: true })
    try {
      await daemon.request("task.ensureWorktree", { taskId })
    } catch (err) {
      await daemon.request("task.worktreeOnly", { taskId, on: false }).catch(() => {})
      throw err
    }
    const refreshed = (await daemon.request<{ task: SerializedTask }>("task.get", { taskId })).task
    return {
      taskId,
      task: refreshed,
      worktreePath: refreshed.worktreePath,
      home: homeDir(),
      ...placed,
      started: false,
      ...warned,
    }
  }
  try {
    const opened = await ctx.runtime.openTab(daemon, deliveryTarget(task), "engine")
    return {
      taskId,
      task,
      engine: launchedEngine(task),
      home: homeDir(),
      ...placed,
      started: true,
      tabId: opened.tab.id,
      session: opened.session,
      ...warned,
    }
  } catch (err) {
    if (!(err instanceof ApiError)) throw err
    throw new ApiError(err.message, err.code, { ...err.data, taskId, ...placed, ...warned })
  }
}

async function handleDeliveryFailure(
  daemon: DaemonRpc,
  ctx: VerbContext,
  placement: Placement,
  taskId: string,
  own: SerializedTask | null,
  replies: boolean,
  prompt: string,
  err: unknown,
): Promise<never> {
  if (own) throw err
  if (isDiskFull(err) || (placement.kind !== "shared" && (await neverMaterialized(daemon, taskId))))
    await daemon.request("task.delete", { taskId }).catch(() => undefined)
  if (placement.kind === "shared") {
    const command = ctx.args.str("command")
    return failSharedChild(daemon, err, taskId, [
      "api",
      "add",
      "--parent",
      placement.parentId,
      "--no-worktree",
      ...(command ? ["--command", command] : []),
      ...(replies ? [] : ["--no-dispatcher"]),
      "--prompt",
      prompt,
    ])
  }
  await persistPrompt(daemon, taskId, prompt)
  throw err
}

async function addOne(
  ctx: VerbContext,
  repo: string,
  repoSet: RepoSetFields,
  placement: Placement,
  parent: SerializedTask | null,
): Promise<unknown> {
  const daemon = daemonOf(ctx)
  const { args } = ctx
  const handoffFrom = args.str("handoff-from")
  const typed = args.promptText()
  const prompt =
    handoffFrom && parent
      ? [await handoffBrief(ctx, parent, handoffFrom, "add"), typed].filter(Boolean).join("\n\n")
      : typed
  const replies = args.bool("no-dispatcher") !== true
  const { payload, title, warnings } = await buildAddPayload(ctx, daemon, repo, repoSet, prompt, replies)
  const warned = addWarnings(ctx, !!parent, warnings)

  const own = await parentOwnConversation(ctx, placement, parent, title)
  const request = placedRequest(placement, payload)
  const res = own
    ? { taskId: own.id, task: own }
    : await daemon.request<{
        taskId: string
        task: SerializedTask
        parentDirty?: boolean
        sharedLinks?: string[]
      }>(request.method, request.payload)
  const placed =
    res.parentDirty === undefined ? {} : { parentDirty: res.parentDirty, sharedLinks: res.sharedLinks ?? [] }
  const taskId = res.taskId
  if (args.bool("activate")) await daemon.request("task.setActive", { taskId })

  let task = res.task
  if (await applyPostCreateFlags(daemon, taskId, args)) {
    task = (await daemon.request<{ task: SerializedTask }>("task.get", { taskId })).task
  }

  if (!prompt) return finishUnpromptedAdd(ctx, daemon, taskId, task, placed, warned)

  const brief = replies ? await withPeerProvenance(daemon, taskId, prompt, handoffFrom !== undefined) : prompt
  const target = own ? { ...deliveryTarget(task), firstConversation: true } : deliveryTarget(task, true)
  const delivered = await deliverArmed(ctx, daemon, taskId, target, brief).catch((err: unknown) =>
    handleDeliveryFailure(daemon, ctx, placement, taskId, own, replies, prompt, err),
  )
  if (!delivered.delivered) {
    throw new ApiError(
      `task ${taskId} created but the prompt was not delivered (paste did not land)`,
      "NOT_DELIVERED",
      {
        taskId,
        engine: launchedEngine(task),
        ...placed,
        ...warned,
      },
    )
  }
  const promptPersisted = await persistPrompt(daemon, taskId, prompt)
  task = (await daemon.request<{ task: SerializedTask }>("task.get", { taskId })).task
  return {
    taskId,
    task,
    engine: launchedEngine(task),
    home: homeDir(),
    ...placed,
    started: delivered.started,
    ...(delivered.deliveryId ? { deliveryId: delivered.deliveryId } : {}),
    engineReady: delivered.engineReady,
    session: delivered.session,
    delivered: delivered.delivered,
    ...(delivered.bytes === undefined ? {} : { bytes: delivered.bytes }),
    ...(delivered.promptEcho ? { promptEcho: delivered.promptEcho } : {}),
    ...(delivered.reason ? { reason: delivered.reason } : {}),
    ...(promptPersisted ? {} : { promptPersisted: false }),
    ...warned,
  }
}

async function neverMaterialized(daemon: DaemonRpc, taskId: string): Promise<boolean> {
  const got = await daemon.request<{ task: SerializedTask }>("task.get", { taskId }).catch(() => null)
  return got?.task.kind === "task" && !got.task.worktreePath
}
