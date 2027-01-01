import { basename, dirname } from "node:path"
import { deriveTitleFromPrompt } from "@sma1lboy/rove-core/orchestrator/title.ts"
import { BridgeError, optBool, optInt, optStr } from "../../transport/protocol.ts"
import { absPath, bool, flag, oneOf, optText, tabId, taskId, text } from "../args.ts"
import type { Args, BridgeApi, OpContext, OpSpec, OpTable } from "../types.ts"
import { ARCHIVE_OPS } from "./archive.ts"
import {
  cloneFolder,
  cloneSource,
  cloneTargets,
  effortLevel,
  engineId,
  gitRef,
  knownRepo,
  model,
  newTaskIds,
  optEffort,
  optGitRef,
  optModel,
  taskOpDeps,
  waitingClones,
} from "./tasks-shared.ts"
import { SPAWN_PROMPT_MAX, SPAWN_STATUSES, scheduledStart, spawnTask } from "./tasks-spawn.ts"

const STATUSES = SPAWN_STATUSES
const DIRECTIONS = ["up", "down", "top"] as const
const SIDES = ["before", "after"] as const
const PROMPT_MAX = SPAWN_PROMPT_MAX

function write(wraps: string, run: OpSpec["run"], destructive = false): OpSpec {
  return { kind: "write", destructive, wraps, run: async (args, ctx) => run(args, ctx) }
}

async function done(call: Promise<unknown>): Promise<Record<string, never>> {
  await call
  return {}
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
    args.engine === undefined || args.engine === null || args.engine === "" ? undefined : engineId(args, "engine")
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

function renameBranch(api: BridgeApi, id: string, branch: string): Promise<unknown> {
  const code = api.codeOf?.(id)
  return api.verb("update", [flag("task-id", code?.taskId ?? id), flag("branch", branch)], code?.machine)
}

export const TASK_WRITE_OPS: OpTable = {
  "task.spawn": write(
    "verb add (`shell`: add --worktree-only + rpc task.worktreeOnly off + tab-new --kind shell --own)",
    spawnTask,
  ),
  "task.rename": write("verb update --task-id --title", (a, c) =>
    done(c.api.verb("update", [flag("task-id", taskId(a)), flag("title", text(a, "title", 200))])),
  ),
  "task.setBranch": write("verb update --task-id --branch", (a, c) =>
    done(renameBranch(c.api, taskId(a), gitRef(a, "branch"))),
  ),
  "task.moveToProject": write("verb update --task-id --project|--no-project", (a, c) =>
    done(
      c.api.verb("update", [
        flag("task-id", taskId(a)),
        a.repo === null ? flag("no-project", "true") : flag("project", absPath(a, "repo")),
      ]),
    ),
  ),
  "task.moveOut": write("verb update --task-id --parent none", (a, c) =>
    done(c.api.verb("update", [flag("task-id", taskId(a)), flag("parent", "none")])),
  ),
  "task.setCommand": write("verb update --task-id --command=<engine id>", async (a, c) => {
    const id = taskId(a)
    const engine = engineId(a, "engine")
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
  "task.group": write("rpc task.group (groupId + title together; neither ungroups)", (a, c) =>
    done(c.api.rpc("task.group", { taskId: taskId(a), groupId: a.groupId, title: a.title })),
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
  "task.resumeInterrupted": write("verb interrupted-resume --task-id --tab|--all", (a, c) =>
    c.api.verb(
      "interrupted-resume",
      a.taskId === undefined ? ["--all"] : [flag("task-id", taskId(a)), flag("tab", tabId(a))],
    ),
  ),
  ...ARCHIVE_OPS,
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
    const engine = engineGiven ? engineId(a, "engine") : undefined
    const mdl = optModel(a)
    const effort = optEffort(a)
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
          ...(effort ? { effort } : {}),
        },
        ...(clones.length > 0 ? { clones } : {}),
        ...(!a.scheduleAt ? { launch: true } : {}),
      })
      if (engine) taskOpDeps.rememberEngine(engine)
      return { pendingStartId: pending.id }
    }
    const dir = problem ? repo : (await c.api.rpc<{ repo: string }>("project.ensure", { repo })).repo
    const id = newTaskIds(a)
    const res = await c.api.rpc<{ taskId: string }>("task.openDir", {
      dir,
      ...(id ? { id } : {}),
      vendor: engine ?? taskOpDeps.preferredEngine(),
      ...(title ? { title } : {}),
      ...(mdl ? { model: mdl } : {}),
      ...(effort ? { effort } : {}),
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
