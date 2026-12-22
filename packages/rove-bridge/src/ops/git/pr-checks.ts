import { homedir } from "node:os"
import { ghText, parseFailedRunLog, runIdFromDetailsUrl } from "@sma1lboy/rove-daemon/daemon/pr/pr-failing-checks.ts"
import { BridgeError } from "../../transport/protocol.ts"
import { optText, taskId, taskWorktree } from "../args.ts"
import { SwrCache } from "../session/swr-cache.ts"
import type { Args, OpContext, OpTable } from "../types.ts"

export type CheckState = "fail" | "pending" | "pass" | "skipped"

export interface CheckRow {
  readonly name: string
  readonly state: CheckState
  readonly durationMs: number | null
  readonly startedAt: number | null
  readonly completedAt: number | null
  readonly url: string
  readonly runId: string | null
}

const VIEW_TIMEOUT_MS = 10_000
const LOG_TIMEOUT_MS = 30_000
const MAX_CHECKS = 60
const CHECKS_TTL_MS = 30_000
const LOG_TTL_MS = 60_000
const MAX_CACHED = 24
const LOG_LINES = 40
const LOG_CHARS = 4000
const PR_URL = /^https:\/\/[\w.-]+\/[\w.-]+\/[\w.-]+\/pull\/\d+$/
const SHA = /^[0-9a-f]{40,64}$/
const RUN_ID = /^\d{1,15}$/
const RANK: Record<CheckState, number> = { fail: 0, pending: 1, pass: 2, skipped: 3 }

export interface PrChecksDeps {
  gh: typeof ghText
  now(): number
}

const realDeps: PrChecksDeps = { gh: ghText, now: Date.now }

function field(entry: unknown, key: string): string {
  const v = typeof entry === "object" && entry !== null ? (entry as Record<string, unknown>)[key] : undefined
  return typeof v === "string" ? v : ""
}

export function checkState(entry: unknown): CheckState {
  const status = field(entry, "status").toUpperCase()
  const conclusion = field(entry, "conclusion").toUpperCase()
  const context = field(entry, "state").toUpperCase()
  if (status && status !== "COMPLETED") return "pending"
  if (conclusion)
    return conclusion === "SUCCESS"
      ? "pass"
      : ["NEUTRAL", "SKIPPED", "CANCELLED"].includes(conclusion)
        ? "skipped"
        : "fail"
  if (context === "SUCCESS") return "pass"
  if (context === "FAILURE" || context === "ERROR") return "fail"
  return "pending"
}

function timeOf(entry: unknown, key: string): number | null {
  const at = Date.parse(field(entry, key))
  return Number.isFinite(at) && at > 0 ? at : null
}

function checkRows(rollup: readonly unknown[]): CheckRow[] {
  const rows = rollup.map((entry, i): CheckRow & { i: number } => {
    const url = field(entry, "detailsUrl") || field(entry, "targetUrl")
    const startedAt = timeOf(entry, "startedAt")
    const completedAt = timeOf(entry, "completedAt")
    return {
      i,
      name: field(entry, "name") || field(entry, "context") || "check",
      state: checkState(entry),
      durationMs:
        startedAt !== null && completedAt !== null && completedAt >= startedAt ? completedAt - startedAt : null,
      startedAt,
      completedAt,
      url,
      runId: runIdFromDetailsUrl(url),
    }
  })
  return rows.sort((a, b) => RANK[a.state] - RANK[b.state] || a.i - b.i).map(({ i: _, ...row }) => row)
}

interface PrTask {
  readonly worktreePath?: string
  readonly prStatus?: { readonly number?: number; readonly url?: string }
}

const slugOf = (url: string | undefined): string | undefined =>
  url && PR_URL.test(url) ? url.replace(/^https:\/\//, "").replace(/\/pull\/\d+$/, "") : undefined

type ChecksReply =
  | { readonly outcome: "ok"; readonly [k: string]: unknown }
  | { readonly outcome: "unavailable"; readonly detail: string }

type LogLoadResult =
  | { readonly ok: true; readonly byJob: ReadonlyMap<string, string[]> }
  | { readonly ok: false; readonly detail: string }

export function prChecksOps(deps: PrChecksDeps = realDeps): OpTable {
  const checks = new SwrCache<string, ChecksReply>({ maxEntries: MAX_CACHED, freshMs: CHECKS_TTL_MS, now: deps.now })
  const logs = new SwrCache<string, LogLoadResult>({
    maxEntries: MAX_CACHED,
    freshMs: LOG_TTL_MS,
    now: deps.now,
  })
  return {
    "pr.checks": {
      kind: "read",
      destructive: false,
      wraps: "gh pr view <n> --json statusCheckRollup,mergeable,mergeStateStatus,reviewDecision,isDraft (cached 30s)",
      async run(a: Args, ctx: OpContext) {
        const id = taskId(a)
        const { task, worktree } = await taskWorktree<PrTask>(ctx.api, id)
        const pr = task.prStatus?.number
        if (pr === undefined) return { outcome: "none" }
        const away = ctx.api.machineOf?.(id) !== undefined
        const url = task.prStatus?.url
        if (away && !slugOf(url)) return { outcome: "unavailable", detail: "the pull request has no address to read" }
        const key = `${id}:${pr}`
        return checks.get(
          key,
          async () => {
            const read = await deps.gh(
              [
                "pr",
                "view",
                away && url ? url : String(pr),
                "--json",
                "statusCheckRollup,mergeable,mergeStateStatus,reviewDecision,isDraft",
              ],
              away ? homedir() : worktree,
              VIEW_TIMEOUT_MS,
            )
            if (!read.ok) return { outcome: "unavailable", detail: read.detail }
            let view: Record<string, unknown>
            try {
              view = JSON.parse(read.stdout) as Record<string, unknown>
            } catch {
              return { outcome: "unavailable", detail: "gh returned unreadable JSON" }
            }
            const rows = checkRows(Array.isArray(view.statusCheckRollup) ? view.statusCheckRollup : [])
            return {
              outcome: "ok",
              total: rows.length,
              checks: rows.slice(0, MAX_CHECKS),
              mergeable: typeof view.mergeable === "string" ? view.mergeable : "",
              mergeState: typeof view.mergeStateStatus === "string" ? view.mergeStateStatus : "",
              review: typeof view.reviewDecision === "string" ? view.reviewDecision : "",
              draft: view.isDraft === true,
            }
          },
          { fresh: a.fresh === true, shouldCache: (res) => res.outcome === "ok" },
        )
      },
    },

    "pr.check": {
      kind: "read",
      destructive: false,
      wraps: "rpc pr.check: asks GitHub now whether the session's branch has a pull request",
      run: (a: Args, { api }: OpContext) => api.rpc("pr.check", { taskId: taskId(a) }),
    },

    "pr.merge": {
      kind: "write",
      destructive: true,
      wraps: "rpc pr.merge: gh pr merge --match-head-commit, only while the head is the one named and checks pass",
      async run(a: Args, { api }: OpContext) {
        const url = optText(a, "url", 300) ?? ""
        const headSha = optText(a, "headSha", 64) ?? ""
        if (!PR_URL.test(url)) throw new BridgeError("BAD_ARGS", "url must be a pull request")
        if (!SHA.test(headSha)) throw new BridgeError("BAD_ARGS", "headSha must be a commit")
        return api.rpc("pr.merge", { taskId: taskId(a), url, headSha })
      },
    },

    "pr.checkLog": {
      kind: "read",
      destructive: false,
      wraps: "gh run view <runId> --log-failed (last 40 lines of one job; cached 60s)",
      async run(a: Args, ctx: OpContext) {
        const id = taskId(a)
        const run = optText(a, "runId", 20) ?? ""
        if (!RUN_ID.test(run)) throw new BridgeError("BAD_ARGS", "runId must be a run number")
        const job = optText(a, "job", 200) ?? ""
        if (!job) throw new BridgeError("BAD_ARGS", "job is required")
        const { task, worktree } = await taskWorktree<PrTask>(ctx.api, id)
        const away = ctx.api.machineOf?.(id) !== undefined
        const slug = away ? slugOf(task.prStatus?.url) : undefined
        if (away && !slug) return { outcome: "unavailable", detail: "the pull request has no address to read" }
        const loaded = await logs.get(
          `${worktree}:${run}`,
          async (): Promise<LogLoadResult> => {
            const read = await deps.gh(
              ["run", "view", run, "--log-failed", ...(slug ? ["-R", slug] : [])],
              away ? homedir() : worktree,
              LOG_TIMEOUT_MS,
            )
            if (!read.ok) return { ok: false, detail: read.detail }
            return { ok: true, byJob: parseFailedRunLog(read.stdout, LOG_LINES) }
          },
          { shouldCache: (val) => val.ok },
        )
        if (!loaded.ok) return { outcome: "unavailable", detail: loaded.detail }
        const tail = (loaded.byJob.get(job) ?? []).join("\n")
        return tail ? { outcome: "ok", tail: tail.slice(-LOG_CHARS) } : { outcome: "none" }
      },
    },
  }
}

export const PR_CHECKS_OPS: OpTable = prChecksOps()
