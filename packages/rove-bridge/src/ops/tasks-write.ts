import { basename, dirname } from "node:path"
import { argvToParams } from "@sma1lboy/rove-api/cli/api/invoke.ts"
import { AUTO_MACHINE } from "@sma1lboy/rove-core/machines/forward.ts"
import { deriveTitleFromPrompt } from "@sma1lboy/rove-core/orchestrator/title.ts"
import { MULTI_REPO_CAP } from "@sma1lboy/rove-daemon/task-tree"
import { BridgeError, optBool, optInt, optStr } from "../protocol.ts"
import { absPath, bool, flag, isAbsPath, oneOf, optOneOf, optShellLine, optText, taskId, text } from "./args.ts"
import { commandFromTask } from "./tasks-command-from.ts"
import {
  checkAgentEngines,
  cloneFolder,
  cloneSource,
  cloneTargets,
  effortLevel,
  engineId,
  gitRef,
  knownRepo,
  model,
  optGitRef,
  optModel,
  optProfile,
  parseAgents,
  promptOn,
  remoteRepoRef,
  taskOpDeps,
  waitingClones,
} from "./tasks-shared.ts"
import type { Args, OpContext, OpSpec, OpTable } from "./types.ts"

const STATUSES = ["backlog", "in_progress", "in_review", "done", "canceled", "error"] as const
const DIRECTIONS = ["up", "down", "top"] as const
const SIDES = ["before", "after"] as const
const PROMPT_MAX = 100_000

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

function scheduledStart(args: Args): { at: string; prompt: string } | undefined {
  if (args.scheduleAt === undefined || args.scheduleAt === null || args.scheduleAt === "") return undefined
  const at = text(args, "scheduleAt", 40)
  if (!Number.isFinite(Date.parse(at))) throw new BridgeError("BAD_ARGS", "scheduleAt must be an ISO-8601 time")
  return { at, prompt: text(args, "schedulePrompt", PROMPT_MAX) }
}

function write(wraps: string, run: OpSpec["run"], destructive = false): OpSpec {
  return { kind: "write", destructive, wraps, run: async (args, ctx) => run(args, ctx) }
}

async function done(call: Promise<unknown>): Promise<Record<string, never>> {
  await call
  return {}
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

async function spawn(raw: Args, ctx: OpContext): Promise<unknown> {
  const targets = await cloneTargets(raw, MULTI_REPO_CAP)
  const clones = waitingClones(targets)
  const args = withClones(raw, targets)
  const asked = optText(args, "machine", 64)
  const auto = asked === AUTO_MACHINE
  const sandbox = optOneOf(args, "sandbox", ["e2b"])
  const repo = (asked && !auto) || sandbox ? remoteRepoRef(args, "repo") : absPath(args, "repo")
  const title = optText(args, "title", 200)
  const prompt = optText(args, "prompt", PROMPT_MAX)
  const branch = optGitRef(args, "branch")
  const baseBranch = optGitRef(args, "baseBranch")
  const mdl = optModel(args)
  const effort =
    args.effort === undefined || args.effort === null || args.effort === "" ? undefined : effortLevel(args, "effort")
  const count = optInt(args, "count", 1, 10)
  const agentsGiven = args.agents !== undefined && args.agents !== null && args.agents !== ""
  const status = optOneOf(args, "status", STATUSES)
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
  const profile = optProfile(args, typeof args.engine === "string" ? args.engine : taskOpDeps.preferredEngine())
  if (profile && (parallel || machine || shell)) {
    throw new BridgeError("BAD_ARGS", "profile takes one engine on this machine")
  }
  if (shell && (parallel || prompt || machine || later || start || engineGiven || mdl || effort)) {
    throw new BridgeError("BAD_ARGS", "shell takes no prompt, engine, model, effort, machine or scheduled start")
  }
  if (parallel && branch) throw new BridgeError("BAD_ARGS", "branch cannot be shared by parallel tasks")
  if (agentsGiven && engineGiven) throw new BridgeError("BAD_ARGS", "engine conflicts with agents")
  const plan = agentsGiven ? parseAgents(args) : undefined
  if (plan && !machine) await checkAgentEngines(plan, ctx)
  const engine = !engineGiven ? undefined : there ? text(args, "engine", 64) : await engineId(args, "engine", ctx)

  const carried = await commandFromTask(args, ctx, { engine, machine, parallel })

  const argv = [flag("repo", repo)]
  if (machine && !there) argv.push(flag("workspace-on", machine))
  if (clone) argv.push(flag("clone", "true"))
  if (sandbox) argv.push(flag("sandbox", sandbox))
  for (const extra of extras) argv.push(flag("repo", extra.repo))
  for (const extra of extras) if (extra.baseRef) argv.push(flag("base-for", `${extra.repo}=${extra.baseRef}`))
  if (title) argv.push(flag("title", title))
  if (branch) argv.push(flag("branch", branch))
  if (baseBranch) argv.push(flag("base-branch", baseBranch))
  if (noWorktree) argv.push(flag("no-worktree", "true"))
  if (engine) argv.push(flag("command", carried ?? engine))
  if (effort) argv.push(flag("effort", effort))
  if (mdl) argv.push(flag("model", mdl))
  if (profile) argv.push(flag("profile", profile))
  if (count !== undefined) argv.push(flag("count", count))
  if (plan) argv.push(flag("agents", plan.map((p) => `${p.id}:${p.n}`).join(",")))
  if (status) argv.push(flag("status", status))
  if (pin) argv.push(flag("pin", "true"))
  if (prompt) argv.push(flag("prompt", there ? await promptOn(there, prompt) : prompt))
  if (start) argv.push(flag("start", "true"))
  if (shell) {
    const cut = await ctx.api.verb<{ taskId?: string }>("add", [...argv, flag("worktree-only", "true")])
    if (typeof cut.taskId !== "string") throw new BridgeError("BAD_RESULT", "add returned no task id")
    await ctx.api.rpc("task.worktreeOnly", { taskId: cut.taskId, on: false })
    const line = shellLine ? [flag("type", shellLine)] : []
    await ctx.api.verb("tab-new", [flag("task-id", cut.taskId), flag("kind", "shell"), "--own", ...line])
    return { taskIds: [cut.taskId] }
  }
  if (later) {
    const pending = await ctx.api.rpc<{ id: string }>("pendingStart.add", {
      ...later,
      title: title ?? deriveTitleFromPrompt(later.prompt),
      repo: targets.find((c) => c.dir === repo)?.url ?? repo,
      create: { via: "add", params: argvToParams("add", argv) },
      ...(clones.length > 0 ? { clones } : {}),
    })
    if (engine) taskOpDeps.rememberEngine(engine)
    return { taskIds: [], pendingStartId: pending.id }
  }

  if (optBool(args, "background") || clones.length > 0) {
    if (!prompt || there || !(sandbox || clone || targets.length > 0)) {
      throw new BridgeError(
        "BAD_ARGS",
        "background takes a prompt and a new sandbox, a repo to clone, or a clone on another machine",
      )
    }
    const { prompt: _prompt, ...params } = argvToParams("add", argv)
    const pending = await ctx.api.rpc<{ id: string }>("pendingStart.add", {
      at: new Date().toISOString(),
      prompt,
      title: title ?? deriveTitleFromPrompt(prompt),
      repo: targets.find((c) => c.dir === repo)?.url ?? repo,
      launch: true,
      create: { via: "add", params },
      ...(clones.length > 0 ? { clones } : {}),
    })
    if (engine && !there) taskOpDeps.rememberEngine(engine)
    return { taskIds: [], pendingStartId: pending.id }
  }

  const res = await ctx.api.verb<{
    taskId?: string
    groupId?: string
    tasks?: ReadonlyArray<{ taskId?: string }>
  }>("add", argv, there)
  if (engine && !there) taskOpDeps.rememberEngine(engine)
  if (Array.isArray(res.tasks)) {
    const taskIds = res.tasks.flatMap((t) => (typeof t.taskId === "string" ? [t.taskId] : []))
    return { taskIds, ...(res.groupId ? { groupId: res.groupId } : {}) }
  }
  if (typeof res.taskId !== "string") throw new BridgeError("BAD_RESULT", "add returned no task id")
  return { taskIds: [res.taskId], ...(auto && machine ? { machine } : {}) }
}

const PROGRESS_GAP_MS = 150

async function clone(args: Args, ctx: OpContext): Promise<unknown> {
  const url = await cloneSource(args)
  const urlProblem = taskOpDeps.validateGitUrl(url)
  if (urlProblem) throw new BridgeError("BAD_ARGS", urlProblem)
  const managed = args.parentDir === undefined ? taskOpDeps.managedClone(url) : null
  if (managed?.ready) return { path: managed.dir }
  const parentDir = managed ? dirname(managed.dir) : absPath(args, "parentDir")
  const given = managed ? basename(managed.dir) : optStr(args, "folder")
  const folder = cloneFolder(given ?? taskOpDeps.findAvailableFolderName(parentDir, taskOpDeps.deriveFolderName(url)))
  const targetProblem = taskOpDeps.validateCloneTarget(parentDir, folder)
  if (targetProblem) throw new BridgeError("BAD_ARGS", targetProblem)
  let lastSent = 0
  const result = await taskOpDeps.cloneRepo(url, taskOpDeps.resolveCloneTarget(parentDir, folder), (line) => {
    const now = Date.now()
    if (now - lastSent < PROGRESS_GAP_MS) return
    lastSent = now
    ctx.progress?.(line)
  })
  if (!result.ok) throw new BridgeError("CLONE_FAILED", result.error)
  return { path: result.path }
}

async function adopt(args: Args, ctx: OpContext): Promise<unknown> {
  const repo = await knownRepo(args, ctx)
  const worktreePath = absPath(args, "worktreePath")
  const branch = optGitRef(args, "branch")
  const title = optText(args, "title", 200)
  const engine =
    args.engine === undefined || args.engine === null || args.engine === ""
      ? undefined
      : await engineId(args, "engine", ctx)
  const found = await ctx.api.rpc<{ worktrees?: ReadonlyArray<{ path: string }> }>("worktree.discoverAdoptable", {
    repo,
  })
  if (!(found.worktrees ?? []).some((w) => w.path === worktreePath)) {
    throw new BridgeError("NOT_ADOPTABLE", `${worktreePath} is not an adoptable worktree of ${repo}`)
  }
  const res = await ctx.api.rpc<{ task: { id: string } }>("worktree.adopt", {
    repo,
    worktreePath,
    ...(branch ? { branch } : {}),
    ...(title ? { title } : {}),
    ...(engine ? { vendor: engine } : {}),
  })
  return { taskId: res.task.id }
}

async function legacyCleanup(args: Args, ctx: OpContext): Promise<unknown> {
  const title = text(args, "title", 200)
  const prompt = text(args, "prompt", PROMPT_MAX)
  const found = await ctx.api.rpc<{ tasks?: ReadonlyArray<{ repo: string }> }>("worktree.legacyAdopted", {})
  const first = found.tasks?.[0]
  if (!first) throw new BridgeError("NOTHING_TO_CLEAN", "no leftover sessions to clean up")
  const saved = await ctx.api.rpc<{ repo: string }>("project.ensure", { repo: first.repo }).catch(() => null)
  if (!saved) {
    const res = await ctx.api.verb<{ taskId?: string }>("add", [
      flag("repo", first.repo),
      flag("title", title),
      flag("prompt", prompt),
    ])
    if (typeof res.taskId !== "string") throw new BridgeError("BAD_RESULT", "add returned no task id")
    return { taskId: res.taskId }
  }
  const { taskId } = await ctx.api.rpc<{ taskId: string }>("task.openDir", { dir: saved.repo, title })
  await ctx.api.verb("send", [flag("task-id", taskId), flag("prompt", prompt)])
  return { taskId }
}

async function archive(args: Args, ctx: OpContext): Promise<unknown> {
  const id = taskId(args)
  const archived = bool(args, "archived")
  const argv = [flag("task-id", id)]
  if (archived && optBool(args, "force")) argv.push(flag("force", "true"))
  if (archived && optBool(args, "promote")) argv.push(flag("promote-children", "true"))
  const res = await ctx.api.verb<{ ids?: string[] }>(archived ? "archive" : "unarchive", argv)
  return { ids: res.ids ?? [] }
}

export const TASK_WRITE_OPS: OpTable = {
  "task.spawn": write(
    "verb add (`shell`: add --worktree-only + rpc task.worktreeOnly off + tab-new --kind shell --own)",
    spawn,
  ),
  "task.rename": write("verb update --task-id --title", (a, c) =>
    done(c.api.verb("update", [flag("task-id", taskId(a)), flag("title", text(a, "title", 200))])),
  ),
  "task.setBranch": write("verb update --task-id --branch", (a, c) =>
    done(c.api.verb("update", [flag("task-id", taskId(a)), flag("branch", gitRef(a, "branch"))])),
  ),
  "task.moveToProject": write("verb update --task-id --project|--no-project", (a, c) =>
    done(
      c.api.verb("update", [
        flag("task-id", taskId(a)),
        a.repo === null ? flag("no-project", "true") : flag("project", absPath(a, "repo")),
      ]),
    ),
  ),
  "task.setCommand": write("verb update --task-id --command=<engine id>", async (a, c) => {
    const id = taskId(a)
    const engine = await engineId(a, "engine", c)
    const res = await c.api.verb<{ protocol?: string }>("update", [flag("task-id", id), flag("command", engine)])
    return res.protocol ? { protocol: res.protocol } : {}
  }),
  "task.setModel": write("verb update --task-id --model", (a, c) =>
    done(c.api.verb("update", [flag("task-id", taskId(a)), flag("model", model(a))])),
  ),
  "task.setEffort": write("verb update --task-id --effort", (a, c) =>
    done(c.api.verb("update", [flag("task-id", taskId(a)), flag("effort", effortLevel(a))])),
  ),
  "task.setStatus": write("verb update --task-id --status", (a, c) =>
    done(c.api.verb("update", [flag("task-id", taskId(a)), flag("status", oneOf(a, "status", STATUSES))])),
  ),
  "task.pin": write("verb update --task-id --pinned", (a, c) =>
    done(c.api.verb("update", [flag("task-id", taskId(a)), flag("pinned", String(bool(a, "pinned")))])),
  ),
  "task.keep": write("verb update --task-id --kept", (a, c) =>
    done(c.api.verb("update", [flag("task-id", taskId(a)), flag("kept", String(bool(a, "kept")))])),
  ),
  "task.notes": write("rpc task.notes (notes replace + todo ops, applied together)", (a, c) => {
    const notes = optText(a, "notes", 20_000)
    const ops = a.ops
    if (ops !== undefined && (!Array.isArray(ops) || ops.length > 50)) {
      throw new BridgeError("BAD_ARGS", "ops must be a list of at most 50")
    }
    return c.api.rpc("task.notes", {
      taskId: taskId(a),
      ...(notes !== undefined ? { notes } : {}),
      ...(ops ? { ops } : {}),
    })
  }),
  "task.scheduleStart": write("rpc task.scheduleStart", async (a, c) => {
    const at = text(a, "at", 40)
    if (!Number.isFinite(Date.parse(at))) throw new BridgeError("BAD_ARGS", "at must be an ISO-8601 time")
    return c.api.rpc("task.scheduleStart", { taskId: taskId(a), at, prompt: text(a, "prompt", PROMPT_MAX) })
  }),
  "pendingStart.list": {
    kind: "read",
    destructive: false,
    wraps: "rpc pendingStart.list",
    run: (_a, c) => c.api.rpc("pendingStart.list"),
  },
  "pendingStart.cancel": write("rpc pendingStart.cancel", (a, c) =>
    done(c.api.rpc("pendingStart.cancel", { id: text(a, "id", 64) })),
  ),
  "pendingStart.retry": write("rpc pendingStart.retry", (a, c) =>
    done(c.api.rpc("pendingStart.retry", { id: text(a, "id", 64) })),
  ),
  "task.cancelScheduledStart": write("rpc task.cancelScheduledStart", (a, c) =>
    done(c.api.rpc("task.cancelScheduledStart", { taskId: taskId(a) })),
  ),
  "task.startScheduledNow": write("rpc task.startScheduledNow", (a, c) =>
    c.api.rpc("task.startScheduledNow", { taskId: taskId(a) }),
  ),
  "task.autoFixCi": write("verb update --task-id --auto-fix-ci", (a, c) =>
    done(c.api.verb("update", [flag("task-id", taskId(a)), flag("auto-fix-ci", bool(a, "enabled") ? "on" : "off")])),
  ),
  "task.resumeQuota": write("rpc task.resumeQuota", (a, c) =>
    done(c.api.rpc("task.resumeQuota", { taskId: taskId(a) })),
  ),
  "task.archive": write("verb archive|unarchive --task-id [--force] [--promote-children]", archive),
  "task.move": write("rpc task.move", (a, c) =>
    done(c.api.rpc("task.move", { taskId: taskId(a), direction: oneOf(a, "direction", DIRECTIONS) })),
  ),
  "project.move": write("rpc project.move (the whole project beside another)", (a, c) =>
    done(
      c.api.rpc("project.move", {
        repo: absPath(a, "repo"),
        target: absPath(a, "target"),
        side: oneOf(a, "side", SIDES),
      }),
    ),
  ),
  "project.forget": write(
    "rpc project.forget",
    async (a, c) => done(c.api.rpc("project.forget", { repo: await knownRepo(a, c) })),
    true,
  ),
  "notes.delete": write(
    "verb note-delete --repo --id",
    async (a, c) => {
      const repo = await knownRepo(a, c)
      const id = optInt(a, "id", 1, Number.MAX_SAFE_INTEGER)
      if (id === undefined) throw new BridgeError("BAD_ARGS", "id must be an integer in 1..")
      const res = await c.api.verb<{ deleted?: boolean }>("note-delete", [flag("repo", repo), flag("id", id)])
      return { deleted: res.deleted === true }
    },
    true,
  ),
  "project.ensure": write("rpc project.ensure", async (a, c) => {
    const repo = absPath(a, "repo")
    const problem = await taskOpDeps.validateRepoPath(repo)
    if (problem) throw new BridgeError("BAD_ARGS", problem)
    return await c.api.rpc<{ repo: string }>("project.ensure", { repo })
  }),
  "task.openMain": write("rpc project.ensure + task.openDir {dir: the project root}", async (a, c) => {
    const repo = absPath(a, "repo")
    const problem = await taskOpDeps.validateRepoPath(repo)
    if (problem) throw new BridgeError("BAD_ARGS", problem)
    const saved = await c.api.rpc<{ repo: string }>("project.ensure", { repo })
    const res = await c.api.rpc<{ taskId: string }>("task.openDir", {
      dir: saved.repo,
      vendor: taskOpDeps.preferredEngine(),
    })
    return { taskId: res.taskId }
  }),
  "task.openCheckout": write("rpc project.ensure + task.openDir {dir: the project root}", async (a, c) => {
    const [target] = await cloneTargets(a, 1)
    const clones = waitingClones(target ? [target] : [])
    const repo = target ? target.dir : absPath(a, "repo")
    const problem = clones.length > 0 ? null : await taskOpDeps.validateRepoPath(repo)
    if (problem && !taskOpDeps.isDirectory(repo)) throw new BridgeError("BAD_ARGS", problem)
    const title = optText(a, "title", 200)
    const engineGiven = a.engine !== undefined && a.engine !== null && a.engine !== ""
    const engine = engineGiven ? await engineId(a, "engine", c) : undefined
    const mdl = optModel(a)
    const profile = optProfile(a, engine ?? taskOpDeps.preferredEngine())
    const prompt = optText(a, "prompt", PROMPT_MAX)
    if (clones.length > 0 && !prompt && !a.scheduleAt)
      throw new BridgeError("BAD_ARGS", "a repo to clone needs a prompt")
    const later =
      scheduledStart(a) ?? (clones.length > 0 && prompt ? { at: new Date().toISOString(), prompt } : undefined)
    if (later) {
      const vendor = engine ?? taskOpDeps.preferredEngine()
      const pending = await c.api.rpc<{ id: string }>("pendingStart.add", {
        ...later,
        title: title ?? deriveTitleFromPrompt(later.prompt),
        repo: target ? target.url : repo,
        create: {
          via: "dir",
          dir: repo,
          project: !problem,
          ...(vendor ? { vendor } : {}),
          ...(mdl ? { model: mdl } : {}),
          ...(profile ? { profile } : {}),
        },
        ...(clones.length > 0 ? { clones } : {}),
        ...(!a.scheduleAt ? { launch: true } : {}),
      })
      if (engine) taskOpDeps.rememberEngine(engine)
      return { pendingStartId: pending.id }
    }
    const dir = problem ? repo : (await c.api.rpc<{ repo: string }>("project.ensure", { repo })).repo
    const res = await c.api.rpc<{ taskId: string }>("task.openDir", {
      dir,
      vendor: engine ?? taskOpDeps.preferredEngine(),
      ...(title ? { title } : {}),
      ...(mdl ? { model: mdl } : {}),
      ...(profile ? { profile } : {}),
    })
    if (engine) taskOpDeps.rememberEngine(engine)
    return { taskId: res.taskId }
  }),
  "worktree.adopt": write("rpc worktree.adopt", adopt),
  "worktree.legacyCleanup": write(
    "rpc worktree.legacyAdopted + project.ensure + task.openDir, then verb send",
    legacyCleanup,
  ),
  "repo.clone": write("helper cloneRepo (git clone, fixed argv)", clone),
  "task.ensureWorktree": write("verb ensure-worktree --task-id", async (a, c) => {
    const res = await c.api.verb<{ worktreePath?: string }>("ensure-worktree", [flag("task-id", taskId(a))])
    if (typeof res.worktreePath !== "string") throw new BridgeError("BAD_RESULT", "ensure-worktree returned no path")
    return { worktreePath: res.worktreePath }
  }),
  "task.removeWorktree": write(
    "verb remove-worktree --task-id --force",
    async (a, c) => {
      const argv = [flag("task-id", taskId(a))]
      if (optBool(a, "force")) argv.push(flag("force", "true"))
      const res = await c.api.verb<{ removed?: boolean; worktreePath?: string; branch?: string }>(
        "remove-worktree",
        argv,
      )
      return {
        removed: res.removed === true,
        ...(res.worktreePath ? { worktreePath: res.worktreePath } : {}),
        ...(res.branch ? { branch: res.branch } : {}),
      }
    },
    true,
  ),
}
