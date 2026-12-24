import os from "node:os"
import type { DaemonOrchestrator, DaemonTask, TaskPRStatus } from "../contracts/contracts.ts"
import type { LandPr, LandPreflightResult, PrRead } from "../contracts/land-contracts.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import type { DaemonRuntimeAdapter } from "../runtime/runtime.ts"
import type { TaskOutcomesStore } from "../stores/task-outcomes.ts"
import { runGit } from "../worktree/worktree-status-runner.ts"
import { ghText } from "./pr-failing-checks.ts"
import { PR_VIEW_TIMEOUT_MS, makeGhPrRunners } from "./pr-gh-runner.ts"
import { type PrSettledListener, type PrViewRunner, isRepoPollable, prOpen } from "./pr-status-collector.ts"

type PrRuntime = Pick<DaemonRuntimeAdapter, "prStatus">

export const PR_NOW_TIMEOUT_MS = 8_000
const PR_MERGE_TIMEOUT_MS = 60_000
const NO_PR_POSSIBLE = new Set(["no-remote", "worktree-missing"])

const runners = new WeakMap<PrRuntime["prStatus"], PrViewRunner>()

const newRunner = (runtime: PrRuntime): PrViewRunner =>
  makeGhPrRunners(runtime.prStatus.classify, runtime.prStatus.viewFields).run

function runnerFor(runtime: PrRuntime): PrViewRunner {
  let run = runners.get(runtime.prStatus)
  if (!run) {
    run = newRunner(runtime)
    runners.set(runtime.prStatus, run)
  }
  return run
}

export const prSettledInto =
  (outcomes: Pick<TaskOutcomesStore, "settle"> | undefined): PrSettledListener =>
  (taskId, justNow) =>
    void outcomes?.settle(taskId, { justNow }).catch((err) => logDaemonError("task-outcomes-settle", err))

interface RepoView {
  readonly name?: string
  readonly repo: string
  readonly branch: string
  readonly worktreePath?: string
  readonly prStatus?: TaskPRStatus
}

const reposOf = (task: DaemonTask): RepoView[] => [
  { repo: task.repo, branch: task.branch, worktreePath: task.worktreePath, prStatus: task.prStatus },
  ...(task.extraRepos ?? []),
]

async function storePr(
  orch: DaemonOrchestrator,
  runtime: PrRuntime,
  taskId: string,
  view: RepoView,
  next: TaskPRStatus,
  onSettled?: PrSettledListener,
): Promise<void> {
  const known = view.prStatus
  if (known && known.lastError === undefined && runtime.prStatus.sameStatus(known, next)) return
  await orch.setPRStatus(taskId, next, view.name)
  if (!prOpen(next) && known?.lifecycle !== next.lifecycle) onSettled?.(taskId, true)
}

async function readRepoPr(
  orch: DaemonOrchestrator,
  runtime: PrRuntime,
  task: DaemonTask,
  view: RepoView,
  run: PrViewRunner,
  onSettled?: PrSettledListener,
): Promise<PrRead> {
  const known = view.prStatus ?? null
  if (!isRepoPollable(task, view)) return { pr: known }
  let timer: ReturnType<typeof setTimeout> | undefined
  const result = await Promise.race([
    run(view.worktreePath ?? "", view.branch, known?.number, prOpen(known ?? undefined)),
    new Promise<{ kind: "error"; error: "timeout" }>((resolve) => {
      timer = setTimeout(() => resolve({ kind: "error", error: "timeout" }), PR_NOW_TIMEOUT_MS)
    }),
  ]).finally(() => clearTimeout(timer))
  if (result.kind === "error")
    return { pr: known, ...(NO_PR_POSSIBLE.has(result.error) ? {} : { unread: result.error }) }
  if (result.kind === "empty") return { pr: known }
  const next = runtime.prStatus.mapView(result.view, new Date().toISOString())
  if (next) await storePr(orch, runtime, task.id, view, next, onSettled)
  return { pr: next ?? known }
}

export async function readPrNow(
  orch: DaemonOrchestrator,
  runtime: PrRuntime,
  taskId: string,
  onSettled?: PrSettledListener,
  run: PrViewRunner = runnerFor(runtime),
): Promise<PrRead> {
  const task = orch.getTask(taskId)
  if (!task) return { pr: null }
  const reads = await Promise.all(reposOf(task).map((view) => readRepoPr(orch, runtime, task, view, run, onSettled)))
  return reads.find((read) => read.pr) ?? reads.find((read) => read.unread) ?? { pr: null }
}

async function commitsSince(view: RepoView, pr: TaskPRStatus, landedOn: string | undefined) {
  if (!pr.headSha || !view.worktreePath || !landedOn || pr.baseRef !== landedOn) return undefined
  const args = ["rev-list", "--count", "HEAD", "--not", pr.headSha, landedOn, `--remotes=*/${landedOn}`]
  const out = await runGit(view.worktreePath, args, AbortSignal.timeout(PR_NOW_TIMEOUT_MS))
  const count = Number.parseInt(out ?? "", 10)
  return Number.isInteger(count) ? count : undefined
}

export async function landPrs(
  orch: DaemonOrchestrator,
  runtime: PrRuntime,
  taskId: string,
  preflight: Pick<LandPreflightResult, "landedOn" | "repos">,
  onSettled?: PrSettledListener,
  run: PrViewRunner = newRunner(runtime),
): Promise<LandPr[]> {
  const task = orch.getTask(taskId)
  if (!task) return []
  const { repos = [] } = preflight
  const extras = new Set((task.extraRepos ?? []).map((extra) => extra.name))
  const views = reposOf(task).map((view) => ({
    view,
    probe: repos.find((row) => (view.name ? row.name === view.name : !extras.has(row.name))),
  }))
  const rows = await Promise.all(
    views
      .filter(({ probe }) => repos.length === 0 || probe)
      .map(async ({ view, probe }): Promise<LandPr | null> => {
        const { pr, unread } = await readRepoPr(orch, runtime, task, view, run, onSettled)
        const repo = repos.length > 1 && probe ? { repo: probe.name } : {}
        if (pr?.lifecycle === "merged") {
          const newCommits = await commitsSince(view, pr, (probe ?? preflight).landedOn)
          return {
            ...repo,
            state: "merged",
            number: pr.number,
            base: pr.baseRef,
            ...(newCommits === undefined ? {} : { newCommits }),
          }
        }
        if (pr && prOpen(pr)) return { ...repo, state: "open", number: pr.number }
        return unread ? { ...repo, state: "unread", reason: unread } : null
      }),
  )
  return rows.filter((row): row is LandPr => row !== null)
}

export type PrMergeResult =
  | { readonly outcome: "merged" | "queued" | "moved" | "notReady" }
  | { readonly outcome: "failed"; readonly detail: string }

function parsed(stdout: string): unknown {
  try {
    return JSON.parse(stdout)
  } catch {
    return null
  }
}

const METHOD_FLAGS: Readonly<Record<string, string>> = { MERGE: "--merge", SQUASH: "--squash", REBASE: "--rebase" }

export async function mergePr(
  orch: DaemonOrchestrator,
  runtime: PrRuntime,
  opts: { readonly taskId: string; readonly url: string; readonly headSha: string },
  onSettled?: PrSettledListener,
  gh: typeof ghText = ghText,
): Promise<PrMergeResult> {
  const task = orch.getTask(opts.taskId)
  const repo = task && reposOf(task).find((view) => view.prStatus?.url === opts.url)
  if (!repo) return { outcome: "failed", detail: "this session has no such pull request" }
  const read = async (): Promise<TaskPRStatus | string> => {
    const res = await gh(
      ["pr", "view", opts.url, "--json", runtime.prStatus.viewFields],
      os.homedir(),
      PR_VIEW_TIMEOUT_MS,
    )
    if (!res.ok) return res.detail
    const pr = runtime.prStatus.mapView(parsed(res.stdout), new Date().toISOString())
    if (!pr) return "gh returned no pull request"
    await storePr(orch, runtime, opts.taskId, repo, pr, onSettled)
    return pr
  }
  const before = await read()
  if (typeof before === "string") return { outcome: "failed", detail: before }
  if (before.lifecycle === "merged") return { outcome: "merged" }
  if (before.headSha !== opts.headSha) return { outcome: "moved" }
  if (!prOpen(before) || before.checkState !== "passing" || before.mergeState !== "CLEAN")
    return { outcome: "notReady" }
  const slug = opts.url.replace(/^https?:\/\//, "").replace(/\/pull\/\d+$/, "")
  const settings = await gh(
    ["repo", "view", slug, "--json", "viewerDefaultMergeMethod"],
    os.homedir(),
    PR_VIEW_TIMEOUT_MS,
  )
  if (!settings.ok) return { outcome: "failed", detail: settings.detail }
  const method =
    METHOD_FLAGS[
      (parsed(settings.stdout) as { viewerDefaultMergeMethod?: string } | null)?.viewerDefaultMergeMethod ?? ""
    ]
  if (!method) return { outcome: "failed", detail: "gh did not say how this repository merges pull requests" }
  const merged = await gh(
    ["pr", "merge", opts.url, method, "--match-head-commit", opts.headSha],
    os.homedir(),
    PR_MERGE_TIMEOUT_MS,
  )
  const after = await read()
  if (typeof after !== "string" && after.lifecycle === "merged") return { outcome: "merged" }
  if (!merged.ok) return { outcome: "failed", detail: merged.detail }
  return { outcome: "queued" }
}
