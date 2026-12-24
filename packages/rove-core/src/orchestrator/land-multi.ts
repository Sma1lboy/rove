import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { pickRepos } from "@sma1lboy/rove-core/orchestrator/task-tree.ts"
import type { Task, TaskId } from "@sma1lboy/rove-core/types/task.ts"
import type {
  LandPreflightResult,
  LandRepoPreflight,
  LandRepoResult,
  LandResult,
} from "@sma1lboy/rove-daemon/daemon/contracts/contracts.ts"
import type { TaskRepoView } from "@sma1lboy/rove-daemon/task-tree.ts"
import { LandConflictError } from "./errors.ts"
import { baseRepoCtx, landGit, landPreflight, landRefusalError } from "./land-preflight.ts"
import { type LandDeps, type LandTaskOpts, finishLanded, landTask } from "./land.ts"
import { type WorktreeExecDeps, defaultExecDeps } from "./worktree/exec-deps.ts"
import { landOutlook } from "./worktree/land-outlook.ts"

export interface LandAllDeps extends Omit<LandDeps, "clearWorktreePath" | "sharesWorktree"> {
  readonly clearRepoWorktreePath: (id: TaskId | string, repoName: string) => Promise<void>
  readonly sharesRepoWorktree: (task: Task, repo: TaskRepoView) => boolean
}

interface Probed {
  readonly repo: TaskRepoView
  readonly view: Task
  readonly row: LandRepoPreflight
}

function viewOf(task: Task, repo: TaskRepoView): Task {
  const { baseRef: _primaryBase, ...rest } = task
  return {
    ...rest,
    repo: repo.repo,
    branch: repo.branch,
    worktreePath: repo.worktreePath,
    ...(repo.baseRef ? { baseRef: repo.baseRef } : {}),
  }
}

function codeOf(message: string): string | undefined {
  return /^([A-Z][A-Z0-9_]{2,}): /.exec(message)?.[1]
}

async function contentLanded(view: Task, landedOn: string, branch: string, deps: WorktreeExecDeps): Promise<boolean> {
  const { exec, dir } = baseRepoCtx(view.repo, deps)
  const merged = await landGit(exec, dir, ["merge-tree", "--write-tree", landedOn, branch], { readOnly: true })
  if (merged.exitCode !== 0) return false
  const base = await landGit(exec, dir, ["rev-parse", `${landedOn}^{tree}`], { readOnly: true })
  const tree = merged.stdout.split("\n")[0]?.trim()
  return base.exitCode === 0 && !!tree && tree === base.stdout.trim()
}

async function probeOne(task: Task, repo: TaskRepoView, deps: WorktreeExecDeps): Promise<Probed> {
  const view = viewOf(task, repo)
  if (!repo.branch.trim()) {
    const row: LandRepoPreflight = {
      name: repo.name,
      status: "skipped",
      branch: "",
      landedOn: "",
      baseDir: repo.repo,
      message: "never materialised — nothing to land",
    }
    return { repo, view, row }
  }
  const pf = await landPreflight(view, deps)
  if (pf.refusal === "MISSING_REF" && !repo.worktreePath.trim()) {
    const row: LandRepoPreflight = {
      ...pf,
      name: repo.name,
      status: "skipped",
      message: `branch '${pf.branch}' is gone and the worktree was already removed — landed earlier`,
    }
    return { repo, view, row }
  }
  if (!pf.refusal && pf.ahead !== 0 && (await contentLanded(view, pf.landedOn, pf.branch, deps))) {
    const row: LandRepoPreflight = {
      ...pf,
      name: repo.name,
      status: "skipped",
      refusal: "EMPTY_BRANCH",
      message: `its changes are already on ${pf.landedOn} — landed earlier`,
    }
    return { repo, view, row }
  }
  const status = !pf.refusal ? "ready" : pf.refusal === "EMPTY_BRANCH" ? "skipped" : "refused"
  return { repo, view, row: { ...pf, name: repo.name, status } }
}

async function probeAll(task: Task, only: string | undefined, deps: WorktreeExecDeps): Promise<Probed[]> {
  const probed: Probed[] = []
  for (const repo of pickRepos(task, only)) probed.push(await probeOne(task, repo, deps))
  return probed
}

export async function landPreflightAll(
  task: Task,
  only?: string,
  deps: WorktreeExecDeps = defaultExecDeps,
  shared: (path: string) => boolean = () => false,
): Promise<LandPreflightResult> {
  const probed = await probeAll(task, only, deps)
  const refused = probed.some((p) => p.row.status === "refused")
  const rows = await Promise.all(
    probed.map(
      async ({ row, repo }): Promise<LandRepoPreflight> =>
        refused || row.status !== "ready"
          ? row
          : { ...row, ...(await landOutlook(repo, row, shared(repo.worktreePath), deps)) },
    ),
  )
  const head =
    rows.find((r) => r.status === "refused") ??
    rows.find((r) => r.conflicts) ??
    rows.find((r) => r.status === "ready") ??
    rows[0]
  if (!head) throw new Error("landPreflight: task has no repos")
  const { name: _name, status: _status, landed: _landed, ...top } = head
  const nothingToLand = rows.every((r) => r.status === "skipped")
  const landed = rows.every((r) => r.landed)
  return {
    ...top,
    ...(landed ? { landed: true as const } : {}),
    ...(nothingToLand && !top.refusal ? { refusal: "EMPTY_BRANCH" as const } : {}),
    repos: rows,
  }
}

function pendingRow(p: Probed): LandRepoResult {
  const { row } = p
  if (row.status === "skipped") {
    const reason =
      row.refusal === "EMPTY_BRANCH" && row.ahead === 0
        ? `nothing ahead of ${row.landedOn} — already landed or untouched`
        : row.message
    return {
      name: row.name,
      status: "skipped",
      branch: row.branch,
      landedOn: row.landedOn,
      ...(reason ? { error: reason } : {}),
    }
  }
  return {
    name: row.name,
    status: "pending",
    branch: row.branch,
    landedOn: row.landedOn,
    ...(row.ahead === undefined ? {} : { ahead: row.ahead }),
  }
}

function summarise(
  strategy: LandResult["strategy"],
  results: readonly LandRepoResult[],
  stopped: LandResult["stopped"],
): LandResult {
  const lead = results.find((r) => r.status === "landed") ?? results.find((r) => r.status === "refused") ?? results[0]
  const kept = results.length > 1 ? results.find((r) => r.worktree?.removed === false) : undefined
  const worktree = kept?.worktree
    ? { ...kept.worktree, reason: `${kept.name}: ${kept.worktree.reason ?? "refused"}` }
    : lead?.worktree
  return {
    branch: lead?.branch ?? "",
    strategy,
    landedOn: lead?.landedOn ?? "",
    commit: lead?.commit ?? "",
    ...(worktree ? { worktree } : {}),
    ...(lead?.branchAnchor ? { branchAnchor: lead.branchAnchor } : {}),
    ...(lead?.branchKept ? { branchKept: lead.branchKept } : {}),
    repos: results,
    ...(stopped ? { stopped } : {}),
  }
}

export async function landTaskAll(
  task: Task,
  opts: LandTaskOpts,
  deps: LandAllDeps,
  only?: string,
): Promise<LandResult> {
  const strategy = opts.strategy ?? "merge"
  const probed = await probeAll(task, only, defaultExecDeps)
  const results = probed.map(pendingRow)

  const refused = probed.findIndex((p) => p.row.status === "refused")
  if (refused >= 0) {
    const { row } = probed[refused] as Probed
    const code = row.refusal ?? "REFUSED"
    const message = row.message ?? code
    results[refused] = { ...results[refused], name: row.name, status: "refused", code, error: message }
    return summarise(strategy, results, { repo: row.name, code, message })
  }
  if (!probed.some((p) => p.row.status === "ready")) {
    const first = probed.find((p) => p.row.refusal)
    if (first?.row.refusal) throw landRefusalError(first.view, { ...first.row, refusal: first.row.refusal })
    throw new Error("landTask: task has no branch to land (never materialised)")
  }

  let stopped: LandResult["stopped"]
  for (const [i, p] of probed.entries()) {
    if (p.row.status !== "ready" || stopped) continue
    try {
      const merged = await landTask(p.view, { strategy })
      results[i] = {
        name: p.repo.name,
        status: "landed",
        branch: merged.branch,
        landedOn: merged.landedOn,
        commit: merged.commit,
        ...(p.row.ahead === undefined ? {} : { ahead: p.row.ahead }),
      }
    } catch (err) {
      const message = errorMessage(err)
      const conflict = err instanceof LandConflictError
      const code = conflict ? "LAND_CONFLICT" : (codeOf(message) ?? "LAND_FAILED")
      results[i] = {
        name: p.repo.name,
        status: conflict ? "conflict" : "failed",
        branch: p.row.branch,
        landedOn: p.row.landedOn,
        code,
        error: message,
      }
      stopped = { repo: p.repo.name, code, message }
    }
  }
  if (stopped) return summarise(strategy, results, stopped)

  const selected = new Set(probed.map((p) => p.repo.name))
  const othersOpen = only !== undefined && pickRepos(task).some((r) => !selected.has(r.name) && r.worktreePath.trim())
  for (const [i, p] of probed.entries()) {
    const row = results[i] as LandRepoResult
    if (!p.repo.branch.trim() || (row.status !== "landed" && row.status !== "skipped")) continue
    if (row.status === "skipped" && p.row.refusal === "MISSING_REF") continue
    if (p.repo.primary && othersOpen) {
      const reason = "kept until every repo has landed: other repos of this task still have worktrees"
      results[i] = {
        ...row,
        worktree: { removed: false, reason },
        ...(opts.deleteBranch ? { branchKept: { reason } } : {}),
      }
      continue
    }
    const repoDeps: LandDeps = {
      worktrees: deps.worktrees,
      tearDownSession: p.repo.primary ? deps.tearDownSession : undefined,
      clearWorktreePath: (id) => deps.clearRepoWorktreePath(id, p.repo.name),
      sharesWorktree: () => deps.sharesRepoWorktree(task, p.repo),
    }
    const done = await finishLanded(
      p.view,
      { branch: p.row.branch, strategy, landedOn: p.row.landedOn, commit: row.commit ?? "" },
      opts,
      repoDeps,
    )
    results[i] = {
      ...row,
      ...(done.worktree && p.view.worktreePath ? { worktree: done.worktree } : {}),
      ...(done.branchAnchor ? { branchAnchor: done.branchAnchor } : {}),
      ...(done.branchKept ? { branchKept: done.branchKept } : {}),
    }
  }
  return summarise(strategy, results, undefined)
}
