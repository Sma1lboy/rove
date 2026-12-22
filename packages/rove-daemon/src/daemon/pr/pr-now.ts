import os from "node:os"
import type { DaemonOrchestrator, DaemonTask, TaskPRStatus } from "../contracts/contracts.ts"
import type { LandPr, PrRead } from "../contracts/land-contracts.ts"
import type { DaemonRuntimeAdapter } from "../runtime/runtime.ts"
import { runGit } from "../worktree/worktree-status-runner.ts"
import { ghText } from "./pr-failing-checks.ts"
import { PR_VIEW_TIMEOUT_MS, makeGhPrRunners } from "./pr-gh-runner.ts"
import { type PrViewRunner, isRepoPollable, prOpen } from "./pr-status-collector.ts"

type PrRuntime = Pick<DaemonRuntimeAdapter, "prStatus">

export const PR_NOW_TIMEOUT_MS = 8_000
const PR_MERGE_TIMEOUT_MS = 60_000
const NO_PR_POSSIBLE = new Set(["no-remote", "worktree-missing"])

const runners = new WeakMap<PrRuntime["prStatus"], PrViewRunner>()

function runnerFor(runtime: PrRuntime): PrViewRunner {
  let run = runners.get(runtime.prStatus)
  if (!run) {
    run = makeGhPrRunners(runtime.prStatus.classify, runtime.prStatus.viewFields).run
    runners.set(runtime.prStatus, run)
  }
  return run
}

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

async function readRepoPr(
  orch: DaemonOrchestrator,
  runtime: PrRuntime,
  task: DaemonTask,
  view: RepoView,
  run: PrViewRunner,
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
  if (next && (known?.lastError !== undefined || !runtime.prStatus.sameStatus(known, next)))
    await orch.setPRStatus(task.id, next, view.name)
  return { pr: next ?? known }
}

export async function readPrNow(
  orch: DaemonOrchestrator,
  runtime: PrRuntime,
  taskId: string,
  run: PrViewRunner = runnerFor(runtime),
): Promise<PrRead> {
  const task = orch.getTask(taskId)
  const [view] = task ? reposOf(task) : []
  return task && view ? readRepoPr(orch, runtime, task, view, run) : { pr: null }
}

async function commitsSince(
  view: RepoView,
  headSha: string | undefined,
  landedOn: string,
): Promise<number | undefined> {
  if (!headSha || !view.worktreePath || !landedOn) return undefined
  const args = ["rev-list", "--count", "HEAD", `^${headSha}`, `^${landedOn}`]
  const count = Number.parseInt(
    (await runGit(view.worktreePath, args, AbortSignal.timeout(PR_NOW_TIMEOUT_MS))) ?? "",
    10,
  )
  return Number.isInteger(count) ? count : undefined
}

export async function landPrs(
  orch: DaemonOrchestrator,
  runtime: PrRuntime,
  taskId: string,
  landedOn: string,
  run: PrViewRunner = runnerFor(runtime),
): Promise<LandPr[]> {
  const task = orch.getTask(taskId)
  if (!task) return []
  const rows = await Promise.all(
    reposOf(task).map(async (view): Promise<LandPr | null> => {
      const { pr, unread } = await readRepoPr(orch, runtime, task, view, run)
      if (pr?.lifecycle === "merged") {
        const newCommits = await commitsSince(view, pr.headSha, landedOn)
        return { state: "merged", number: pr.number, ...(newCommits === undefined ? {} : { newCommits }) }
      }
      if (pr && prOpen(pr)) return { state: "open", number: pr.number }
      return unread ? { state: "unread", reason: unread } : null
    }),
  )
  return rows.filter((row): row is LandPr => row !== null)
}

export type PrMergeResult =
  | { readonly outcome: "merged" | "queued" | "moved" | "notReady" }
  | { readonly outcome: "failed"; readonly detail: string }

const METHOD_FLAGS: Readonly<Record<string, string>> = { MERGE: "--merge", SQUASH: "--squash", REBASE: "--rebase" }

export async function mergePr(
  orch: DaemonOrchestrator,
  runtime: PrRuntime,
  opts: { readonly taskId: string; readonly url: string; readonly headSha: string },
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
    const pr = runtime.prStatus.mapView(JSON.parse(res.stdout), new Date().toISOString())
    if (!pr) return "gh returned no pull request"
    await orch.setPRStatus(opts.taskId, pr, repo.name)
    return pr
  }
  const before = await read()
  if (typeof before === "string") return { outcome: "failed", detail: before }
  if (before.lifecycle === "merged") return { outcome: "merged" }
  if (before.headSha !== opts.headSha) return { outcome: "moved" }
  if (!prOpen(before) || before.checkState !== "passing") return { outcome: "notReady" }
  const slug = opts.url.replace(/^https?:\/\//, "").replace(/\/pull\/\d+$/, "")
  const settings = await gh(
    ["repo", "view", slug, "--json", "viewerDefaultMergeMethod"],
    os.homedir(),
    PR_VIEW_TIMEOUT_MS,
  )
  if (!settings.ok) return { outcome: "failed", detail: settings.detail }
  const method =
    METHOD_FLAGS[(JSON.parse(settings.stdout) as { viewerDefaultMergeMethod?: string }).viewerDefaultMergeMethod ?? ""]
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
