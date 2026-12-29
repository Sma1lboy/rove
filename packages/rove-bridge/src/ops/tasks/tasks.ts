import { GENERIC_PROTOCOL, getEngineProtocol } from "@sma1lboy/rove-core/engine/core/engine-presets.ts"
import { engineSpec } from "@sma1lboy/rove-core/engine/core/engine-spec.ts"
import type { TaskExtraRepo, TaskPRStatus } from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { rollupPr } from "@sma1lboy/rove-daemon/task-tree.ts"
import { engineFor } from "../../feeds/task-rows.ts"
import { knownEngineRows } from "../../rove-ops-engines.ts"
import type { EngineRow } from "../../rove-ops.ts"
import { BridgeError } from "../../transport/protocol.ts"
import { codeWorktree, flag, taskId } from "../args.ts"
import type { Args, OpContext, OpSpec, OpTable } from "../types.ts"
import { engineId, knownRepo, taskOpDeps } from "./tasks-shared.ts"
import { TASK_WRITE_OPS } from "./tasks-write.ts"

const TAIL_MAX = 2000

function read(wraps: string, run: OpSpec["run"]): OpSpec {
  return { kind: "read", destructive: false, wraps, run }
}

interface GetTaskResult {
  readonly task: {
    readonly id: string
    readonly title: string
    readonly repo: string
    readonly branch: string
    readonly worktreePath: string
    readonly kind?: string
    readonly status: string
    readonly pinned?: boolean
    readonly archived?: boolean
    readonly vendor?: string
    readonly command?: string
    readonly model?: string
    readonly modelEffort?: string
    readonly prompt?: string
    readonly baseRef?: string
    readonly groupId?: string
    readonly groupTitle?: string
    readonly createdAt: string
    readonly updatedAt: string
    readonly prStatus?: TaskPRStatus
    readonly extraRepos?: readonly Pick<TaskExtraRepo, "repo" | "baseRef" | "prStatus">[]
    readonly report?: { readonly summary?: string; readonly at: string }
  }
}

async function engineIdOf(t: GetTaskResult["task"], ctx: OpContext): Promise<string | undefined> {
  if (!t.command || t.command === t.vendor) return t.vendor
  const away = ctx.api.machineOf?.(t.id)
  if (away !== undefined) {
    const there = await ctx.api.verb<{ engines?: EngineRow[] }>("engine-list", [], away)
    return engineFor(t as SerializedTask, there.engines ?? [])?.id ?? t.vendor
  }
  return engineFor(t as SerializedTask, knownEngineRows())?.id ?? t.vendor
}

async function engineModels(args: Args): Promise<unknown> {
  const id = engineId(args, "engine")
  const list = engineSpec(getEngineProtocol(id) ?? GENERIC_PROTOCOL).listModels
  return { models: list ? await list("again").catch(() => null) : null }
}

async function codePlace(id: string, api: OpContext["api"]) {
  const code = api.codeOf?.(id)
  if (!code) return {}
  const { task } = await codeWorktree<GetTaskResult["task"]>(api, id)
  const inPlace = (task.kind ?? "task") !== "task"
  return {
    repo: inPlace ? task.worktreePath : task.repo,
    ...(task.baseRef && !inPlace ? { baseRef: task.baseRef } : {}),
    codeOn: { machine: code.machine, ...(inPlace ? { inPlace: true } : {}) },
  }
}

async function taskGet(args: Args, ctx: OpContext): Promise<unknown> {
  const id = taskId(args)
  let t: GetTaskResult["task"] | undefined
  if (ctx.api.localTask && ctx.api.machineOf?.(id) === undefined) {
    const cached = ctx.api.localTask(id)
    if (cached && !cached.hasPrompt) t = cached as unknown as GetTaskResult["task"]
    else t = (await ctx.api.rpc<GetTaskResult>("task.get", { taskId: id })).task
  }
  if (!t) {
    const res = await ctx.api.verb<GetTaskResult>("get-task", [flag("task-id", id)])
    t = res.task
  }
  const pr = rollupPr(t)
  const engine = await engineIdOf(t, ctx)
  return {
    task: {
      id: t.id,
      title: t.title,
      repo: t.repo,
      branch: t.branch,
      worktreePath: t.worktreePath,
      kind: t.kind ?? "task",
      status: t.status,
      pinned: t.pinned === true,
      ...(t.archived ? { archived: true } : {}),
      ...(engine ? { engine } : {}),
      ...(t.command ? { command: t.command } : {}),
      ...(t.model ? { model: t.model } : {}),
      ...(t.modelEffort ? { effort: t.modelEffort } : {}),
      ...(t.prompt ? { prompt: t.prompt } : {}),
      ...(t.baseRef ? { baseRef: t.baseRef } : {}),
      ...(t.groupId ? { groupId: t.groupId } : {}),
      ...(t.groupTitle ? { groupTitle: t.groupTitle } : {}),
      ...(t.extraRepos?.length
        ? { extraRepos: t.extraRepos.map((r) => ({ repo: r.repo, ...(r.baseRef ? { baseRef: r.baseRef } : {}) })) }
        : {}),
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
      ...(pr
        ? {
            pr: {
              ...(pr.number !== undefined ? { number: pr.number } : {}),
              ...(pr.url ? { url: pr.url } : {}),
              lifecycle: pr.lifecycle,
              checkState: pr.checkState,
              ...(pr.reviewDecision ? { reviewDecision: pr.reviewDecision } : {}),
              ...(pr.mergeable ? { mergeable: pr.mergeable } : {}),
              ...(pr.baseRef ? { baseRef: pr.baseRef } : {}),
            },
          }
        : {}),
      ...(t.report ? { report: { summary: t.report.summary ?? "", at: t.report.at } } : {}),
      ...(args.rerun === true ? await codePlace(id, ctx.api) : {}),
    },
  }
}

interface CollectTab {
  readonly id: string
  readonly kind: string
  readonly alive: boolean | null
  readonly exit: {
    readonly code: number | null
    readonly signal: string | null
    readonly layer?: string
    readonly tail?: readonly string[]
  } | null
}

interface CollectRow {
  readonly taskId: string
  readonly running: boolean | null
  readonly activity: { readonly state: string; readonly forMs: number } | null
  readonly changes: { readonly added: number; readonly deleted: number } | null
  readonly base: {
    readonly baseRef: string | null
    readonly ahead: number | null
    readonly behind: number | null
  } | null
  readonly tabs: readonly CollectTab[]
}

async function taskInfo(args: Args, ctx: OpContext): Promise<unknown> {
  const id = taskId(args)
  const res = await ctx.api.verb<{ tasks?: readonly CollectRow[] }>(
    "collect",
    [flag("task-ids", id)],
    ctx.api.machineOf?.(id),
  )
  const row = res.tasks?.[0]
  if (!row) throw new BridgeError("NOT_FOUND", `no task ${id}`)
  return {
    taskId: row.taskId,
    running: row.running ?? null,
    activity: row.activity ? { state: row.activity.state, forMs: row.activity.forMs } : null,
    changes: row.changes ? { added: row.changes.added, deleted: row.changes.deleted } : null,
    base: row.base ? { baseRef: row.base.baseRef, ahead: row.base.ahead, behind: row.base.behind } : null,
    tabs: (row.tabs ?? []).map((tab) => {
      const exit = tab.exit
      const tail = exit?.tail?.join("\n").slice(-TAIL_MAX)
      return {
        id: tab.id,
        kind: tab.kind,
        alive: tab.alive ?? null,
        ...(exit
          ? { exit: { code: exit.code, signal: exit.signal, ...(exit.layer ? { cause: exit.layer } : {}) } }
          : {}),
        ...(tail ? { tail } : {}),
      }
    }),
  }
}

async function repoBranches(args: Args, ctx: OpContext): Promise<unknown> {
  const repo = await knownRepo(args, ctx)
  const [branches, current] = await Promise.all([taskOpDeps.listLocalBranches(repo), taskOpDeps.getCurrentBranch(repo)])
  return { branches, current }
}

async function notesList(args: Args, ctx: OpContext): Promise<unknown> {
  const repo = await knownRepo(args, ctx)
  const res = await ctx.api.verb<{ notes?: readonly unknown[] }>("note-list", [flag("repo", repo)])
  return { notes: res.notes ?? [] }
}

async function worktreeAdoptable(args: Args, ctx: OpContext): Promise<unknown> {
  const repo = await knownRepo(args, ctx)
  const res = await ctx.api.rpc<{ worktrees?: readonly unknown[]; unreadable?: readonly string[] }>(
    "worktree.discoverAdoptable",
    { repo },
  )
  return { worktrees: res.worktrees ?? [], unreadable: res.unreadable ?? [] }
}

async function worktreeLegacyAdopted(_args: Args, ctx: OpContext): Promise<unknown> {
  const res = await ctx.api.rpc<{
    tasks?: ReadonlyArray<{ id: string; title: string; repo: string; worktreePath: string }>
  }>("worktree.legacyAdopted", {})
  return {
    tasks: (res.tasks ?? []).map((t) => ({ id: t.id, title: t.title, repo: t.repo, worktreePath: t.worktreePath })),
  }
}

export const TASK_OPS: OpTable = {
  "task.get": read("verb get-task --task-id", taskGet),
  "task.info": read("verb collect --task-ids (first row, trimmed)", taskInfo),
  "engine.models": read(
    "the engine's own model list; asks its CLI again after a timeout or an empty list",
    engineModels,
  ),
  "repo.branches": read("helpers listLocalBranches + getCurrentBranch", repoBranches),
  "notes.list": read("verb note-list --repo", notesList),
  "worktree.adoptable": read("rpc worktree.discoverAdoptable", worktreeAdoptable),
  "worktree.legacyAdopted": read("rpc worktree.legacyAdopted", worktreeLegacyAdopted),
  ...TASK_WRITE_OPS,
}
