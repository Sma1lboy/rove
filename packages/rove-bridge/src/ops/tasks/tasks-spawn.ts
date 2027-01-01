import { argvToParams } from "@sma1lboy/rove-api/cli/api/runtime/invoke.ts"
import { AUTO_MACHINE, withRepoThere } from "@sma1lboy/rove-core/machines/forward.ts"
import {
  SANDBOX_PROVIDERS,
  SANDBOX_SIZES,
  noGithubInSandbox,
  sandboxGithubAllowed,
} from "@sma1lboy/rove-core/machines/sandbox.ts"
import { deriveTitleFromPrompt } from "@sma1lboy/rove-core/orchestrator/title.ts"
import { MULTI_REPO_CAP } from "@sma1lboy/rove-daemon/task-tree.ts"
import { BridgeError, optBool, optInt } from "../../transport/protocol.ts"
import { absPath, flag, isAbsPath, optOneOf, optShellLine, optText, text } from "../args.ts"
import type { Args, OpContext } from "../types.ts"
import { commandFromTask } from "./tasks-command-from.ts"
import {
  agentPins,
  checkAgentEngines,
  cloneTargets,
  effortLevel,
  engineId,
  newTaskIds,
  optGitRef,
  optModel,
  parseAgents,
  promptOn,
  remoteRepoRef,
  taskOpDeps,
  waitingClones,
} from "./tasks-shared.ts"

export const SPAWN_STATUSES = ["backlog", "in_progress", "in_review", "done", "canceled", "error"] as const
export const SPAWN_PROMPT_MAX = 100_000

function extraRepos(args: Args): Array<{ repo: string; baseRef?: string }> {
  const raw = args.extraRepos
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) throw new BridgeError("BAD_ARGS", "extraRepos must be an array")
  if (raw.length + 1 > MULTI_REPO_CAP) throw new BridgeError("BAD_ARGS", `a task spans at most ${MULTI_REPO_CAP} repos`)
  return raw.map((entry, i) => {
    const item: Args = typeof entry === "object" && entry !== null ? (entry as Args) : {}
    const repo = absPath(item, "repo")
    const baseRef = optGitRef(item, "baseRef")
    if (!repo) throw new BridgeError("BAD_ARGS", `extraRepos[${i}].repo is required`)
    return { repo, ...(baseRef ? { baseRef } : {}) }
  })
}

export function scheduledStart(args: Args): { at: string; prompt: string } | undefined {
  if (args.scheduleAt === undefined || args.scheduleAt === null || args.scheduleAt === "") return undefined
  const at = text(args, "scheduleAt", 40)
  if (!Number.isFinite(Date.parse(at))) throw new BridgeError("BAD_ARGS", "scheduleAt must be an ISO-8601 time")
  return { at, prompt: text(args, "schedulePrompt", SPAWN_PROMPT_MAX) }
}

function withClones(args: Args, targets: readonly { dir: string }[]): Args {
  if (targets.length === 0) return args
  if (args.machine || args.sandbox || optBool(args, "shell")) {
    throw new BridgeError("BAD_ARGS", "clones are made on this machine: no machine, sandbox or shell")
  }
  const given = Array.isArray(args.extraRepos) ? args.extraRepos : []
  const all = [...(args.repo ? [{ repo: args.repo }] : []), ...given, ...targets.map((c) => ({ repo: c.dir }))]
  const [first, ...rest] = all as Args[]
  return { ...args, repo: first?.repo, extraRepos: rest }
}

async function resolveSpawnPlan(raw: Args, ctx: OpContext) {
  const targets = await cloneTargets(raw, MULTI_REPO_CAP)
  const clones = waitingClones(targets)
  const args = withClones(raw, targets)
  const asked = optText(args, "machine", 64)
  const auto = asked === AUTO_MACHINE
  const sandbox = optOneOf(args, "sandbox", [...SANDBOX_PROVIDERS])
  const sandboxSize = optOneOf(args, "sandboxSize", [...SANDBOX_SIZES])
  if (sandboxSize && !sandbox) throw new BridgeError("BAD_ARGS", "sandboxSize needs a sandbox")
  if (sandboxSize && sandbox !== "daytona")
    throw new BridgeError("BAD_ARGS", "sandboxSize only applies to a Daytona sandbox")
  const repo = (asked && !auto) || sandbox ? remoteRepoRef(args, "repo") : absPath(args, "repo")
  const ids = newTaskIds(args)
  const title = optText(args, "title", 200)
  const prompt = optText(args, "prompt", SPAWN_PROMPT_MAX)
  const branch = optGitRef(args, "branch")
  const baseBranch = optGitRef(args, "baseBranch")
  const mdl = optModel(args)
  const effort =
    args.effort === undefined || args.effort === null || args.effort === "" ? undefined : effortLevel(args, "effort")
  const count = optInt(args, "count", 1, 10)
  const agentsGiven = args.agents !== undefined && args.agents !== null && args.agents !== ""
  const status = optOneOf(args, "status", SPAWN_STATUSES)
  const pin = optBool(args, "pin")
  const engineGiven = args.engine !== undefined && args.engine !== null && args.engine !== ""
  const extras = extraRepos(args)
  const clone = optBool(args, "clone")
  const hereOnly =
    extras.length > 0 || count !== undefined || agentsGiven || args.commandFrom || args.scheduleAt || args.start
  if (sandbox && (asked || hereOnly || clone || optBool(args, "noWorktree") || optBool(args, "shell"))) {
    throw new BridgeError(
      "BAD_ARGS",
      "sandbox takes one repo here and a prompt: no machine, clone, count, agents, start, schedule, shell or noWorktree",
    )
  }
  const machine = !auto ? asked : hereOnly ? undefined : await taskOpDeps.autoMachine(repo, baseBranch)
  if (clone && !machine) throw new BridgeError("BAD_ARGS", "clone needs a machine")
  if (clone && isAbsPath(repo, "win32")) throw new BridgeError("BAD_ARGS", "clone needs a repo id, not a path")
  if (extras.length > 0 && machine)
    throw new BridgeError("BAD_ARGS", "a multi-repo task must keep every repo on this machine")

  const parallel = count !== undefined || agentsGiven
  const there = machine !== undefined && (optBool(args, "engineThere") === true || parallel) ? machine : undefined
  if (count !== undefined && agentsGiven) throw new BridgeError("BAD_ARGS", "count and agents are exclusive")
  const noWorktree = optBool(args, "noWorktree") === true
  if (noWorktree && (!machine || there || clone || branch || baseBranch)) {
    throw new BridgeError(
      "BAD_ARGS",
      "noWorktree takes a machine with the agent here, and no clone, branch or baseBranch",
    )
  }
  if (parallel && !prompt) throw new BridgeError("BAD_ARGS", "count/agents need a prompt")
  const later = scheduledStart(args)
  const start = optBool(args, "start")
  if ((later || start) && (parallel || prompt || machine || (later && start))) {
    throw new BridgeError(
      "BAD_ARGS",
      "start and a scheduled start each take no prompt, count, agents, machine or each other",
    )
  }
  const shell = optBool(args, "shell")
  const shellLine = shell ? optShellLine(args, "type") : undefined
  if (shell && (parallel || prompt || machine || later || start || engineGiven || mdl || effort)) {
    throw new BridgeError("BAD_ARGS", "shell takes no prompt, engine, model, effort, machine or scheduled start")
  }
  if (parallel && branch) throw new BridgeError("BAD_ARGS", "branch cannot be shared by parallel tasks")
  if (agentsGiven && engineGiven) throw new BridgeError("BAD_ARGS", "engine conflicts with agents")
  const plan = agentsGiven ? parseAgents(args) : undefined
  if (plan && !machine) checkAgentEngines(plan)
  const agentModels = agentPins(args, "agentModels", plan)
  const agentEfforts = agentPins(args, "agentEfforts", plan)
  const engine = !engineGiven ? undefined : there ? text(args, "engine", 64) : engineId(args, "engine")
  const carried = await commandFromTask(args, ctx, { engine, machine, parallel })
  return {
    args,
    targets,
    clones,
    auto,
    sandbox,
    sandboxSize,
    repo,
    ids,
    title,
    prompt,
    branch,
    baseBranch,
    mdl,
    effort,
    count,
    status,
    pin,
    extras,
    clone,
    machine,
    there,
    noWorktree,
    later,
    start,
    shell,
    shellLine,
    plan,
    agentModels,
    agentEfforts,
    engine,
    carried,
    sentBefore: optBool(args, "sentBefore") ? (path: string) => !taskOpDeps.isHere(path) : undefined,
  }
}

type SpawnPlan = Awaited<ReturnType<typeof resolveSpawnPlan>>

async function buildSpawnArgv(p: SpawnPlan): Promise<string[]> {
  const argv = [flag("repo", p.repo)]
  if (p.machine && !p.there) argv.push(flag("workspace-on", p.machine))
  if (p.clone) argv.push(flag("clone", "true"))
  if (p.sandbox) argv.push(flag("sandbox", p.sandbox))
  if (p.sandboxSize) argv.push(flag("sandbox-size", p.sandboxSize))
  for (const extra of p.extras) argv.push(flag("repo", extra.repo))
  for (const extra of p.extras) if (extra.baseRef) argv.push(flag("base-for", `${extra.repo}=${extra.baseRef}`))
  if (p.ids && !p.there) argv.push(flag("id", p.ids))
  if (p.title) argv.push(flag("title", p.title))
  if (p.branch) argv.push(flag("branch", p.branch))
  if (p.baseBranch) argv.push(flag("base-branch", p.baseBranch))
  if (p.noWorktree) argv.push(flag("no-worktree", "true"))
  if (p.engine) argv.push(flag("command", p.carried ?? p.engine))
  if (p.effort) argv.push(flag("effort", p.effort))
  if (p.mdl) argv.push(flag("model", p.mdl))
  if (p.count !== undefined) argv.push(flag("count", p.count))
  if (p.plan) argv.push(flag("agents", p.plan.map((entry) => `${entry.id}:${entry.n}`).join(",")))
  if (p.agentModels) argv.push(flag("agent-models", p.agentModels))
  if (p.agentEfforts) argv.push(flag("agent-efforts", p.agentEfforts))
  if (p.status) argv.push(flag("status", p.status))
  if (p.pin) argv.push(flag("pin", "true"))
  if (p.prompt) argv.push(flag("prompt", p.there ? await promptOn(p.there, p.prompt, p.sentBefore) : p.prompt))
  if (p.start) argv.push(flag("start", "true"))
  return argv
}

export async function spawnTask(raw: Args, ctx: OpContext): Promise<unknown> {
  const p = await resolveSpawnPlan(raw, ctx)
  const argv = await buildSpawnArgv(p)
  const notice = p.sandbox === "daytona" && !sandboxGithubAllowed(p.sandbox) ? noGithubInSandbox(p.sandbox) : undefined
  if (p.shell) {
    const cut = await ctx.api.verb<{ taskId?: string }>("add", [...argv, flag("worktree-only", "true")])
    if (typeof cut.taskId !== "string") throw new BridgeError("BAD_RESULT", "add returned no task id")
    await ctx.api.rpc("task.worktreeOnly", { taskId: cut.taskId, on: false })
    const line = p.shellLine ? [flag("type", p.shellLine)] : []
    await ctx.api.verb("tab-new", [flag("task-id", cut.taskId), flag("kind", "shell"), "--own", ...line])
    return { taskIds: [cut.taskId] }
  }
  if (p.later) {
    const pending = await ctx.api.rpc<{ id: string }>("pendingStart.add", {
      ...p.later,
      title: p.title ?? deriveTitleFromPrompt(p.later.prompt),
      repo: p.targets.find((c) => c.dir === p.repo)?.url ?? p.repo,
      create: { via: "add", params: argvToParams("add", argv) },
      ...(p.clones.length > 0 ? { clones: p.clones } : {}),
    })
    if (p.engine) taskOpDeps.rememberEngine(p.engine)
    return { taskIds: [], pendingStartId: pending.id }
  }
  if (optBool(p.args, "background") || p.clones.length > 0) {
    if (!p.prompt || p.there || !(p.sandbox || p.clone || p.targets.length > 0)) {
      throw new BridgeError(
        "BAD_ARGS",
        "background takes a prompt and a new sandbox, a repo to clone, or a clone on another machine",
      )
    }
    const { prompt: _prompt, ...params } = argvToParams("add", argv)
    const pending = await ctx.api.rpc<{ id: string }>("pendingStart.add", {
      at: new Date().toISOString(),
      prompt: p.prompt,
      title: p.title ?? deriveTitleFromPrompt(p.prompt),
      repo: p.targets.find((c) => c.dir === p.repo)?.url ?? p.repo,
      launch: true,
      create: { via: "add", params },
      ...(p.clones.length > 0 ? { clones: p.clones } : {}),
    })
    if (p.engine && !p.there) taskOpDeps.rememberEngine(p.engine)
    return { taskIds: [], pendingStartId: pending.id, ...(notice ? { sandboxNotice: notice } : {}) }
  }
  const add = () =>
    ctx.api.verb<{ taskId?: string; groupId?: string; tasks?: ReadonlyArray<{ taskId?: string }> }>(
      "add",
      argv,
      p.there,
    )
  const res = await (p.machine && !p.auto ? withRepoThere(add) : add())
  if (p.engine && !p.there) taskOpDeps.rememberEngine(p.engine)
  if (Array.isArray(res.tasks)) {
    const taskIds = res.tasks.flatMap((t) => (typeof t.taskId === "string" ? [t.taskId] : []))
    return {
      taskIds,
      ...(res.groupId ? { groupId: res.groupId } : {}),
      ...(notice ? { sandboxNotice: notice } : {}),
    }
  }
  if (typeof res.taskId !== "string") throw new BridgeError("BAD_RESULT", "add returned no task id")
  return {
    taskIds: [res.taskId],
    ...(p.auto && p.machine ? { machine: p.machine } : {}),
    ...(notice ? { sandboxNotice: notice } : {}),
  }
}
