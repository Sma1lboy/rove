import path from "node:path"
import { botSessionRenamed } from "@sma1lboy/rove-core/bots/session.ts"
import { listBots } from "@sma1lboy/rove-core/bots/store.ts"
import { taskRows } from "@sma1lboy/rove-core/client/daemon-session.ts"
import { GENERIC_PROTOCOL, resolveCommandProtocol } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { renameTabsSnapshot } from "@sma1lboy/rove-core/tabs/tab-snapshot.ts"
import type { TaskStatus } from "@sma1lboy/rove-core/types/task.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import type { ReparentResult } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { DEFAULT_BATCH_CONCURRENCY, batchFailureRow, mapConcurrent, parseTaskIds } from "../handlers/batch-helpers.ts"
import { daemonOf, simpleRpc } from "../handlers/handler-helpers.ts"
import {
  assertEngineAcceptsEffort,
  assertEngineAcceptsModel,
  taskEngine,
  vendorToRecord,
} from "../handlers/session/handlers-engines.ts"
import { ownSession, replyTabOf } from "../runtime/dispatcher.ts"
import { TASK_STATUSES } from "../tabs/task-statuses.ts"
import { F } from "./flags.ts"
import { ApiError, type VerbContext, type VerbSpec, helpStep } from "./types.ts"

const TASK_FIELDS = [
  "title",
  "branch",
  "parent",
  "project",
  "no-project",
  "command",
  "model",
  "effort",
  "pinned",
  "kept",
  "connector",
  "require-report",
  "auto-fix-ci",
  "status",
  "progress",
] as const
const REPORT_FLAGS = ["report-branch", "report-pr", "report-summary"] as const
const PROGRESS_MAX = 300

async function renameTab(ctx: VerbContext, taskId: string, tabId: string): Promise<unknown> {
  const title = ctx.args.str("title")
  const others = [...TASK_FIELDS, ...REPORT_FLAGS].filter((f) => f !== "title" && ctx.args.str(f) !== undefined)
  if (title === undefined || others.length > 0) {
    throw new ApiError("--tab only renames a tab: pass --title and no other field", "BAD_FLAG", {
      hint: "Update the task's own fields in a separate call without --tab.",
    })
  }
  const daemon = daemonOf(ctx)
  if (!(await renameTabsSnapshot(daemon, taskId, tabId, title))) {
    throw new ApiError(`task ${taskId} has no tab ${tabId}`, "TAB_NOT_FOUND", {
      hint: "`get-task` lists the addressable tab ids in .tabs[].id",
      nextCommandArgs: ["api", "get-task", "--task-id", taskId],
    })
  }
  const reply = await daemon.request<{ clients?: number }>("terminalTab.rename", { taskId, tabId, title })
  return { ok: true, taskId, tabId, title, renamed: true, clients: reply.clients ?? 0 }
}

export async function resolveTarget(ctx: VerbContext, verb = "update"): Promise<string> {
  const explicit = ctx.args.str("task-id")
  if (explicit) return explicit
  const self = await ownSession(daemonOf(ctx))
  if (!self) {
    throw new ApiError(
      "no --task-id given and the caller is not a verified rove session — pass --task-id ID",
      "MISSING_TARGET",
      helpStep(verb),
    )
  }
  return self.taskId
}

async function projectRoot(ctx: VerbContext): Promise<string | undefined> {
  const raw = ctx.args.str("project")?.trim()
  if (raw === undefined) return undefined
  if (raw === "") throw new ApiError("--project cannot be empty — pass the repo's path", "BAD_FLAG")
  const root = await ctx.runtime.resolveRepoRoot(path.resolve(ctx.caller.cwd ?? process.cwd(), raw))
  if (!(await ctx.runtime.isUsableRepo(root))) {
    throw new ApiError(`--project ${raw} is not inside a git repository`, "NOT_A_GIT_REPO", {
      hint: "clone or `git init` the project first, then pass its path",
    })
  }
  return root
}

const NO_PARENT = "none"

async function reparentGroup(ctx: VerbContext, groupId: string): Promise<unknown> {
  const parent = ctx.args.str("parent")
  const stray = ["task-id", "task-ids", "tab", ...TASK_FIELDS.filter((f) => f !== "parent"), ...REPORT_FLAGS].filter(
    (f) => ctx.args.str(f) !== undefined,
  )
  if (parent === undefined || parent === "" || stray.length > 0) {
    throw new ApiError(
      `--group moves a whole fan-out round and takes only --parent ID (or \`none\`)${stray.length > 0 ? ` — drop ${stray.map((f) => `--${f}`).join(", ")}` : ""}`,
      "BAD_FLAG",
      helpStep("update"),
    )
  }
  const daemon = daemonOf(ctx)
  const tasks = await taskRows(daemon, ["id", "groupId"])
  const members = tasks.filter((t) => t.groupId === groupId)
  if (members.length === 0) {
    throw new ApiError(`no tasks in group ${groupId}`, "TASK_NOT_FOUND", {
      hint: "the groupId is the one `add --count` returned; any surviving sibling's `.groupId` in `list` recovers it",
      nextCommandArgs: ["api", "list"],
    })
  }
  if (members.some((t) => t.id === parent)) {
    throw new ApiError(
      `${parent} is itself a member of group ${groupId} — a round cannot move under one of its own`,
      "PARENT_IN_GROUP",
      {
        hint: "pick a parent outside the round, or move the members one by one with --task-id",
      },
    )
  }
  const parentTaskId = parent === NO_PARENT ? null : parent
  const replyTab = parentTaskId === null ? undefined : await replyTabOf(ctx.runtime, daemon, parentTaskId)
  const results = await mapConcurrent(members, DEFAULT_BATCH_CONCURRENCY, async (task) => {
    try {
      const moved = await simpleRpc<ReparentResult>(ctx, "task.setParent", {
        taskId: task.id,
        parentTaskId,
        ...(replyTab ? { replyTab } : {}),
      })
      return { taskId: task.id, status: "moved" as const, ...moved }
    } catch (err) {
      return batchFailureRow(task.id, err)
    }
  })
  const failures = results.filter((r) => r.status === "failed").length
  return { ok: failures === 0, groupId, count: members.length, failures, results }
}

type ParsedUpdate = Awaited<ReturnType<typeof parseUpdateFields>>

async function parseUpdateFields(ctx: VerbContext) {
  const title = ctx.args.str("title")
  const branch = ctx.args.str("branch")
  const parent = ctx.args.str("parent")
  const command = ctx.args.str("command")?.trim()
  const model = ctx.args.str("model")?.trim()
  const effort = ctx.args.str("effort")?.trim()
  const pinned = ctx.args.bool("pinned")
  const kept = ctx.args.bool("kept")
  const connector = ctx.args.str("connector")?.trim()
  const requireReport = ctx.args.enumOf<"on" | "off">("require-report")
  const autoFixCi = ctx.args.enumOf<"on" | "off">("auto-fix-ci")
  const status = ctx.args.enumOf<TaskStatus>("status")
  const progress = ctx.args.present("progress") ? (ctx.args.str("progress") ?? "") : undefined
  const report = {
    reportBranch: ctx.args.str("report-branch"),
    reportPr: ctx.args.int("report-pr"),
    reportSummary: ctx.args.str("report-summary"),
  }
  const reporting = Object.values(report).some((v) => v !== undefined)
  if (TASK_FIELDS.every((f) => ctx.args.str(f) === undefined) && progress === undefined && !reporting) {
    throw new ApiError(
      `nothing to update — pass at least one of ${TASK_FIELDS.map((f) => `--${f}`).join(", ")}`,
      "BAD_FLAG",
      {
        nextCommandArgs: ["api", "update", "--help"],
      },
    )
  }
  if (reporting && status === undefined) {
    throw new ApiError("--report-* is recorded with a status: pass --status too", "BAD_FLAG", {
      hint: "A worker reporting delivery usually passes --status in_review (or done).",
    })
  }
  if (command === "") throw new ApiError("--command cannot be empty", "BAD_FLAG")
  if (progress !== undefined && progress.replace(/\s+/g, " ").trim().length > PROGRESS_MAX) {
    throw new ApiError(`--progress is one line of at most ${PROGRESS_MAX} characters`, "BAD_FLAG", {
      hint: "Say what is happening now; the full account belongs in the final report.",
    })
  }
  if (parent === "")
    throw new ApiError("--parent cannot be empty — pass a task id, or `none` for top level", "BAD_FLAG")

  const noProject = ctx.args.bool("no-project") === true
  if (noProject && ctx.args.str("project") !== undefined) {
    throw new ApiError("--project and --no-project conflict — pass one", "CONFLICTING_FLAGS")
  }
  const project = noProject ? null : await projectRoot(ctx)
  const protocol = command ? resolveCommandProtocol(command) : undefined
  return {
    title,
    branch,
    parent,
    command,
    protocol,
    model,
    effort,
    pinned,
    kept,
    connector,
    requireReport,
    autoFixCi,
    status,
    progress,
    report,
    noProject,
    project,
  }
}

async function refuseBotSelfRename(daemon: ReturnType<typeof daemonOf>, taskId: string): Promise<void> {
  const bot = listBots().find((row) => row.taskId === taskId)
  if (!bot || (await ownSession(daemon))?.taskId !== taskId) return
  throw new ApiError(
    `this session is the bot "${bot.name}": its title is its name, which is the owner's to choose`,
    "BOT_RENAME_REFUSED",
    {
      hint: "nothing was changed. Drop --title and run the rest again; if the owner asked you to name or rename yourself, run `rove api bot-rename --name NAME`",
      nextCommandArgs: ["api", "bot-rename", "--help"],
    },
  )
}

async function applyUpdate(ctx: VerbContext, taskId: string, fields: ParsedUpdate): Promise<Record<string, unknown>> {
  const { title, branch, parent, command, protocol, model, effort, pinned, kept, connector, requireReport, autoFixCi } =
    fields
  const { status, progress, report, noProject, project } = fields
  const daemon = daemonOf(ctx)
  if (title !== undefined) await refuseBotSelfRename(daemon, taskId)
  let task: SerializedTask | undefined
  let engine: VendorId | undefined
  if (model !== undefined || effort !== undefined) {
    task = (await daemon.request<{ task: SerializedTask }>("task.get", { taskId })).task
    engine = taskEngine(command ? { ...task, command } : task)
    const recover = ["api", "get-task", "--task-id", taskId]
    if (model !== undefined) assertEngineAcceptsModel(engine, model, recover)
    if (effort !== undefined) assertEngineAcceptsEffort(engine, effort, recover)
  }

  const applied: string[] = []
  const step = async <T>(names: readonly string[], method: string, payload: Record<string, unknown>): Promise<T> => {
    let reply: T
    try {
      reply = await simpleRpc<T>(ctx, method, { taskId, ...payload })
    } catch (err) {
      if (applied.length === 0) throw err
      const message = err instanceof Error ? err.message : String(err)
      const code = err instanceof ApiError ? err.code : "PARTIAL_UPDATE"
      throw new ApiError(`--${names.join("/--")} failed after ${applied.join(", ")} applied: ${message}`, code, {
        applied: [...applied],
        failed: names,
      })
    }
    applied.push(...names)
    return reply
  }

  let reparented: ReparentResult | undefined
  if (parent !== undefined) {
    const parentTaskId = parent === NO_PARENT ? null : parent
    const replyTab = parentTaskId === null ? undefined : await replyTabOf(ctx.runtime, daemon, parentTaskId)
    reparented = await step<ReparentResult>(["parent"], "task.setParent", {
      parentTaskId,
      ...(replyTab ? { replyTab } : {}),
    })
  }
  let regrouped: { repo: string | null; moved: readonly string[] } | undefined
  if (project !== undefined) {
    regrouped = await step([noProject ? "no-project" : "project"], "task.moveToProject", { repo: project })
  }
  if (branch !== undefined) await step(["branch"], "task.setBranch", { branch })

  if (command) await step(["command"], "task.setCommand", { command, vendor: protocol })
  if (task && engine) {
    const recorded = vendorToRecord(protocol ? { ...task, vendor: protocol } : task, engine)
    const names = [...(model !== undefined ? ["model"] : []), ...(effort !== undefined ? ["effort"] : [])]
    await step(names, "task.setVendor", { vendor: recorded, model, effort })
  }
  if (title !== undefined) {
    await step(["title"], "task.rename", { title })
    await botSessionRenamed(daemon, taskId, title)
  }
  if (pinned !== undefined) await step(["pinned"], "task.pin", { pinned })
  if (kept !== undefined) await step(["kept"], "task.keep", { kept })
  if (connector !== undefined) {
    await step(["connector"], "task.connector", {
      connector: connector === "" || connector === "none" ? null : connector,
    })
  }
  if (requireReport !== undefined) {
    await step(["require-report"], "task.requireReport", { required: requireReport === "on" })
  }
  if (autoFixCi !== undefined) await step(["auto-fix-ci"], "task.autoFixCi", { enabled: autoFixCi === "on" })
  if (status !== undefined) await step(["status"], "task.status", { status, ...report })
  if (progress !== undefined) await step(["progress"], "task.progress", { note: progress.trim() || null })

  return {
    ok: true,
    taskId,
    updated: applied,
    ...(reparented ? { parent: reparented } : {}),
    ...(regrouped
      ? {
          project: {
            repo: regrouped.repo,
            moved: regrouped.moved,
            note: "regrouped only — the PTYs, cwd, worktree and branch stay where they were",
          },
        }
      : {}),
    ...(command ? { command, protocol, ...(protocol === GENERIC_PROTOCOL ? { generic: true } : {}) } : {}),
    ...(engine ? { engine } : {}),
  }
}

async function updateTask(ctx: VerbContext): Promise<unknown> {
  const group = ctx.args.str("group")
  if (group !== undefined) return reparentGroup(ctx, group)
  const taskIdsFlag = ctx.args.str("task-ids")
  if (taskIdsFlag !== undefined) {
    if (ctx.args.str("task-id") !== undefined) {
      throw new ApiError("pass --task-id or --task-ids, not both", "BAD_FLAG", helpStep("update"))
    }
    if (ctx.args.str("tab") !== undefined) {
      throw new ApiError("--tab renames one task's tab; it only goes with --task-id", "BAD_FLAG", helpStep("update"))
    }
    if (ctx.args.str("branch") !== undefined) {
      throw new ApiError(
        "--branch names one branch and cannot be shared across --task-ids",
        "BAD_FLAG",
        helpStep("update"),
      )
    }
    const ids = parseTaskIds(taskIdsFlag)
    const fields = await parseUpdateFields(ctx)
    const results = await mapConcurrent(ids, DEFAULT_BATCH_CONCURRENCY, async (id) => {
      try {
        return { ...(await applyUpdate(ctx, id, fields)), status: "updated" as const }
      } catch (err) {
        return batchFailureRow(id, err)
      }
    })
    const failures = results.filter((r) => r.status === "failed").length
    return { ok: failures === 0, count: ids.length, failures, results }
  }
  const tabId = ctx.args.str("tab")
  const taskId = tabId !== undefined ? ctx.args.require("task-id") : await resolveTarget(ctx)
  if (tabId !== undefined) return renameTab(ctx, taskId, tabId)
  return applyUpdate(ctx, taskId, await parseUpdateFields(ctx))
}

export const EDIT_VERBS: readonly VerbSpec[] = [
  {
    name: "update",
    brief: "Change a task's title, branch, parent, engine, pin, status or report.",
    group: "edit",
    summary:
      "Change a task's metadata — any combination of title, branch (git branch -m if materialized, else recorded), parent, engine --command / --model / --effort (take effect on the next session rebuild), pin, and status + worker report — in one call. The flags are checked before anything is written; then they apply in order parent → branch → engine → title/pin/status, and a refusal mid-way names what already applied (`applied`). --parent ID re-parents the task without touching its engine, tabs, worktree or branch: the stored parent is ID's top-level ancestor (children never nest, as with `add` from a child; the task's own children come along, listed in `.parent.moved`) and the task's reply address becomes ID itself, so its bare `send` reaches ID (the caller's own tab when run from inside ID, else ID's live engine tab, else tab-1). `--parent none` makes the task top level and drops a reply address that pointed into its old tree. A parent must live on the same machine as the task. Archiving the stored parent, or `delete --cascade` on it, takes the task along. Pass --task-ids a,b,c instead of --task-id to apply the same update concurrently to many tasks (excluding --tab and --branch; returns { ok, count, failures, results }). --group G --parent ID moves a whole fan-out round instead and takes nothing else. With --tab, renames that Terminal Tab instead (the API twin of the TUI's f2) and takes only --title. The status is a cosmetic LABEL: `--status canceled` closes, stops and cleans up nothing — `delete` ends a task. The --report-* fields record what the WORKER CLAIMS it delivered (`.report` on `get-task` / `collect`), deliberately apart from `.prStatus`, which the daemon polled from the forge; they merge onto any previous report and need --status. --progress records what the worker is doing now as `.progress` ({ note, at }), shown by `context`: it is delivered to no tab, raises no Inbox row, and leaves the status and report alone, so it is the way to leave a progress line without interrupting the dispatcher. Returns { updated } — the fields written, in order.",
    flags: [
      {
        ...F.taskId(false),
        description:
          "Target task id (from `list` / `add`). Default: the calling session's own task, from the verified $ROVE_TASK_ID (an unverifiable env is MISSING_TARGET, never a guess).",
      },
      F.taskIds(
        "Comma-separated task ids to update concurrently (excludes --tab and --branch). Mutually exclusive with --task-id and --group.",
      ),
      {
        name: "title",
        type: "string",
        placeholder: "T",
        description: "New task title (or, with --tab, the tab's name).",
      },
      {
        name: "tab",
        type: "string",
        placeholder: "TAB",
        description:
          "Rename this Terminal Tab (id from `get-task` .tabs[].id, e.g. tab-2) instead of the task; needs --task-id, and only --title may accompany it. TAB_NOT_FOUND when the task's snapshot names no such tab.",
      },
      { name: "branch", type: "string", placeholder: "B", description: "New branch name." },
      {
        name: "parent",
        type: "string",
        placeholder: "ID|none",
        description:
          "Move the task under this task (its engine, tabs, worktree and branch stay as they are), or `none` to make it top level. Refusals: PARENT_NOT_FOUND, PARENT_IS_SELF, PARENT_CYCLE, PARENT_ARCHIVED (the parent, or its top-level ancestor, is archived: unarchive it first), TASK_NOT_MOVABLE, REMOTE_PARENT_UNSUPPORTED.",
      },
      {
        name: "project",
        type: "string",
        placeholder: "PATH",
        description:
          "Move a top-level task (and its children) under the project at PATH (relative paths resolve against $PWD; any directory inside the repo names its main checkout), which becomes a project if it was not one. Only the grouping changes: the live session, tabs, cwd, worktree and branch stay exactly where they are, so a running engine keeps its conversation. Moving a worktree task back to the repo that cut it clears the link. Refusals: NOT_A_GIT_REPO, SAME_PROJECT, TASK_NOT_MOVABLE (a routine session or a multi-repo task), CHILD_NOT_MOVABLE (move its parent; children follow), REMOTE_MOVE_UNSUPPORTED.",
      },
      {
        name: "no-project",
        type: "bool",
        description:
          "Move a top-level directory session (and its children) back into Ungrouped; the reverse of --project, with the same guarantee that nothing on disk or in the session moves. Worktree children stay in the repo that cut them and still show under it. `.project.repo` is null. Refusals: SAME_PROJECT (already Ungrouped), TASK_NOT_MOVABLE (a worktree session, a routine session or a multi-repo task), CHILD_NOT_MOVABLE, REMOTE_MOVE_UNSUPPORTED. Conflicts with --project (CONFLICTING_FLAGS).",
      },
      {
        name: "group",
        type: "string",
        placeholder: "GROUPID",
        description:
          "With --parent: move every task of one fan-out round (the `groupId` that `add --count` returns). Takes nothing but --parent; a member's refusal is recorded in `results`, and a parent inside the round is PARENT_IN_GROUP.",
      },
      {
        ...F.command(),
        description:
          "New engine launch command — an engine id from `engine-list` or a full command line. The protocol Rove speaks to it is derived from it; the result reports which (`generic: true` when the command names no engine Rove knows).",
      },
      {
        name: "model",
        type: "string",
        placeholder: "MODEL",
        description:
          "Pin a model, passed to the engine VERBATIM in its own spelling (claude alias or id, codex slug, pi/omp pattern); `engine-list` .models are suggestions, not a closed list. BAD_MODEL when the engine declares no model flag.",
      },
      {
        name: "effort",
        type: "string",
        placeholder: "LEVEL",
        description:
          "Reasoning effort level the task's engine declares (claude: low/medium/high/xhigh/max; codex: low/medium/high/xhigh/max/ultra/persistent; pi: off/minimal/low/medium/high/xhigh/max; omp adds persistent and auto; `engine-list` shows every engine's). BAD_EFFORT names the accepted levels.",
      },
      {
        name: "pinned",
        type: "bool",
        placeholder: "BOOL",
        description: "true pins the task to the top of the sidebar, false unpins.",
      },
      {
        name: "kept",
        type: "bool",
        placeholder: "BOOL",
        description:
          "true marks the task as the attempt kept from a parallel round (`add --count` / `--agents`); false clears the mark. A flag only: it archives nothing, and other attempts of the round are untouched.",
      },
      {
        name: "connector",
        type: "string",
        placeholder: "ID",
        description:
          "Marks the task as the session a chat connector answers through (`weixin`, a mod's id such as `lark`): its project sorts below every other in the sidebar. `none` clears it.",
      },
      {
        name: "require-report",
        type: "enum",
        values: ["on", "off"],
        description:
          "on: every later `send` to this task arms a delivery the agent must close with `report --delivery <id>` (a turn that ends without one raises a `report_missing` Inbox row); off: back to plain sends.",
      },
      {
        name: "auto-fix-ci",
        type: "enum",
        values: ["on", "off"],
        description:
          "on: when this task's PR checks go red on a new head sha and its engine is at rest, the daemon types the fix-CI prompt (with the failing logs) into the engine, at most once per sha and 3 times in all, then stops and raises an Inbox row; the count starts over when the checks pass. Never interrupts a running turn. off: stop and forget the count.",
      },
      {
        name: "status",
        type: "enum",
        values: TASK_STATUSES,
        description: "New lifecycle label (cosmetic — see summary).",
      },
      {
        name: "report-branch",
        type: "string",
        placeholder: "B",
        description: "The branch the worker says holds the work (a CLAIM — `.branch` is the task's actual branch).",
      },
      {
        name: "report-pr",
        type: "int",
        placeholder: "N",
        description:
          "The PR number the worker says it opened (a CLAIM — `.prStatus.number` is what the daemon read from the forge).",
      },
      { name: "report-summary", type: "string", placeholder: "TEXT", description: "One line of what was delivered." },
      {
        name: "progress",
        type: "string",
        placeholder: "TEXT",
        description:
          "One line (at most 300 characters) of what the worker is doing now, replacing the previous one; '' clears it. Passive: read by `context` and `get-task`, delivered to no one.",
      },
    ],
    handler: updateTask,
  },
]
