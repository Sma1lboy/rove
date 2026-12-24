import { runAsync } from "@sma1lboy/rove-core/lib/node/process/run-async.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import type { Published, PublishedRepo } from "@sma1lboy/rove-daemon/daemon/contracts/land-contracts.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { refuseSshSession } from "@sma1lboy/rove-daemon/ssh-session.ts"
import { type TaskRepoView, taskRepos } from "@sma1lboy/rove-daemon/task-tree.ts"
import { daemonOf } from "../handlers/handler-helpers.ts"
import { F } from "./flags.ts"
import { ApiError, type VerbContext, type VerbSpec } from "./types.ts"
import { attachSessionPr } from "./verbs-pr.ts"

async function run(cwd: string, cmd: string, args: readonly string[]): Promise<{ ok: boolean; out: string }> {
  const res = await runAsync(cmd, args, { cwd, timeoutMs: 120_000 })
  return { ok: res.ok, out: res.error ?? `${res.stdout}${res.stderr}`.trim() }
}

async function nothingToPush(repo: TaskRepoView): Promise<boolean> {
  if (!repo.baseRef) return false
  const ahead = await run(repo.worktreePath, "git", ["rev-list", "--count", `${repo.baseRef}..${repo.branch}`])
  return ahead.ok && ahead.out === "0"
}

async function publishRepo(repo: TaskRepoView, remote: string, several: boolean): Promise<PublishedRepo> {
  const { name, branch, worktreePath: cwd } = repo
  if (!cwd || !branch) return { name, branch, pushed: false, pr: null, error: "no worktree or branch" }
  if (several && (await nothingToPush(repo))) return { name, branch, pushed: false, pr: null, unchanged: true }
  const push = await run(cwd, "git", ["push", "-u", remote, branch])
  if (!push.ok) return { name, branch, pushed: false, pr: null, error: `git push to ${remote} failed: ${push.out}` }

  const existing = await run(cwd, "gh", ["pr", "view", branch, "--json", "url", "-q", ".url"])
  if (existing.ok && existing.out.startsWith("http")) return { name, branch, pushed: true, pr: { url: existing.out } }
  const base = repo.baseRef ? ["--base", repo.baseRef.replace(`${remote}/`, "")] : []
  const created = await run(cwd, "gh", ["pr", "create", "--fill", "--head", branch, ...base])
  const url = created.out.split("\n").find((line) => line.startsWith("http"))
  if (created.ok && url) return { name, branch, pushed: true, pr: { url } }
  return { name, branch, pushed: true, pr: null, prError: created.out || "gh pr create failed" }
}

async function attachAll(ctx: VerbContext, taskId: string, repos: readonly PublishedRepo[]) {
  for (const { pr } of repos) {
    if (!pr) continue
    try {
      await attachSessionPr(ctx, taskId, pr.url)
    } catch (err) {
      return { attachError: errorMessage(err) }
    }
  }
  return {}
}

export const PUBLISH_VERB: VerbSpec = {
  name: "publish",
  brief: "Push a task's branch and open its pull request, or return the open one.",
  group: "lifecycle",
  summary:
    "Push a task's branch to its remote (`origin` unless --remote) and open its pull request with `gh`, or return the one already open. What `land` does for a task on another machine. A multi-repo task pushes every repo that has commits and opens one PR in each. Returns { branch, pushed, pr: { url } | null, prError?, repos: [{ name, branch, pushed, pr, prError?, error?, unchanged? }] }: the top level is the primary repo, `repos` is all of them, and a repo with `error` was not pushed (`unchanged`: it had no commits). `prError` says why no PR (gh missing or not signed in, a non-GitHub remote, no commits ahead); the push still happened. PUSH_FAILED when nothing was pushed. Refuses a task with no worktree or no branch.",
  flags: [
    F.taskId(),
    { name: "remote", type: "string", placeholder: "NAME", description: "Remote to push to. Default: origin." },
  ],
  handler: async (ctx): Promise<Published> => {
    const taskId = ctx.args.require("task-id")
    const { task } = await daemonOf(ctx).request<{ task: SerializedTask }>("task.get", { taskId })
    refuseSshSession(task, "publish")
    if (!task.worktreePath || !task.branch) {
      throw new ApiError(`task ${taskId} has no worktree or branch to publish`, "NO_WORKTREE", {
        nextCommandArgs: ["api", "ensure-worktree", "--task-id", taskId],
      })
    }
    const remote = ctx.args.str("remote") ?? "origin"
    const views = taskRepos(task)
    const repos: PublishedRepo[] = []
    for (const view of views) repos.push(await publishRepo(view, remote, views.length > 1))
    if (!repos.some((repo) => repo.pushed)) {
      const why = repos.flatMap((repo) =>
        repo.error ? [views.length > 1 ? `${repo.name}: ${repo.error}` : repo.error] : [],
      )
      throw new ApiError(why.join("\n") || "no repository of this task has commits to push", "PUSH_FAILED")
    }
    const primary = repos[0] as PublishedRepo
    return {
      branch: task.branch,
      pushed: primary.pushed,
      pr: primary.pr,
      ...(primary.prError ? { prError: primary.prError } : {}),
      repos,
      ...(await attachAll(ctx, taskId, repos)),
    }
  },
}
