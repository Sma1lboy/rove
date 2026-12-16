import { logDaemonError, logDaemonInfo } from "../infra/crash-log.ts"
import { PR_VIEW_TIMEOUT_MS, spawnGh } from "./pr-gh-runner.ts"

export const MAX_FAILING_JOBS = 3
export const MAX_TAIL_LINES = 200
export const RUN_LOG_TIMEOUT_MS = 30_000

export interface PrFailingCheck {
  readonly jobName: string
  readonly conclusion: string
  readonly url: string
  readonly tail: string
}

export interface PrChecksUnavailable {
  readonly reason: "gh_failed" | "gh_error"
  readonly detail: string
}

export interface PrFailingChecksResult {
  readonly checks: readonly PrFailingCheck[]
  readonly totalFailing: number
  readonly unavailable?: PrChecksUnavailable
}

export interface FailingCheckTarget {
  readonly jobName: string
  readonly conclusion: string
  readonly url: string
  readonly runId: string | null
}

function stringField(value: unknown, key: string): string {
  if (typeof value !== "object" || value === null) return ""
  const field = (value as Record<string, unknown>)[key]
  return typeof field === "string" ? field : ""
}

export function runIdFromDetailsUrl(url: string): string | null {
  return /\/actions\/runs\/(\d+)\b/.exec(url)?.[1] ?? null
}

export function failingCheckTargets(rollup: readonly unknown[]): FailingCheckTarget[] {
  const targets: FailingCheckTarget[] = []
  for (const entry of rollup) {
    const status = stringField(entry, "status").toUpperCase()
    const conclusion = stringField(entry, "conclusion").toUpperCase()
    const contextState = stringField(entry, "state").toUpperCase()
    let failedAs: string | null = null
    if (status && status !== "COMPLETED") failedAs = null
    else if (conclusion) {
      const noFault = ["SUCCESS", "NEUTRAL", "SKIPPED", "CANCELLED"].includes(conclusion)
      failedAs = noFault ? null : conclusion
    } else if (contextState === "FAILURE" || contextState === "ERROR") failedAs = contextState
    if (failedAs === null) continue
    const url = stringField(entry, "detailsUrl") || stringField(entry, "targetUrl")
    targets.push({
      jobName: stringField(entry, "name") || stringField(entry, "context") || "check",
      conclusion: failedAs,
      url,
      runId: runIdFromDetailsUrl(url),
    })
  }
  return targets
}

export function parseFailedRunLog(text: string, maxLines: number = MAX_TAIL_LINES): Map<string, string[]> {
  const byJob = new Map<string, string[]>()
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\r$/, "")
    if (line.length === 0) continue
    const firstTab = line.indexOf("\t")
    if (firstTab <= 0) continue
    const job = line.slice(0, firstTab)
    const secondTab = line.indexOf("\t", firstTab + 1)
    const body = (secondTab === -1 ? line.slice(firstTab + 1) : line.slice(secondTab + 1)).replace(/^﻿/, "")
    let lines = byJob.get(job)
    if (!lines) {
      lines = []
      byJob.set(job, lines)
    }
    lines.push(body)
    if (lines.length > maxLines) lines.shift()
  }
  return byJob
}

export function joinFailingChecks(
  targets: readonly FailingCheckTarget[],
  logsByJob: ReadonlyMap<string, string[]>,
): PrFailingChecksResult {
  const checks = targets.slice(0, MAX_FAILING_JOBS).map((target) => ({
    jobName: target.jobName,
    conclusion: target.conclusion,
    url: target.url,
    tail: (logsByJob.get(target.jobName) ?? []).join("\n"),
  }))
  return { checks, totalFailing: targets.length }
}

export async function ghText(
  args: readonly string[],
  cwd: string,
  timeoutMs: number,
): Promise<{ ok: true; stdout: string } | { ok: false; detail: string }> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await spawnGh(args, cwd, controller.signal)
    if (res.status === 0) return { ok: true, stdout: res.stdout }
    const stderr = res.stderr.trim()
    if (res.spawnError) return { ok: false, detail: stderr || "gh could not be started — is the GitHub CLI installed?" }
    if (controller.signal.aborted) return { ok: false, detail: `gh timed out after ${timeoutMs}ms` }
    return { ok: false, detail: stderr || `gh exited ${res.status}` }
  } finally {
    clearTimeout(timer)
  }
}

export async function readFailingChecks(opts: {
  readonly worktreePath: string
  readonly prNumber: number
}): Promise<PrFailingChecksResult> {
  try {
    const rollupRead = await ghText(
      ["pr", "view", String(opts.prNumber), "--json", "statusCheckRollup"],
      opts.worktreePath,
      PR_VIEW_TIMEOUT_MS,
    )
    if (!rollupRead.ok) {
      logDaemonInfo("pr-failing-checks", `gh could not read PR #${opts.prNumber}: ${rollupRead.detail}`)
      return { checks: [], totalFailing: 0, unavailable: { reason: "gh_failed", detail: rollupRead.detail } }
    }
    const parsed = JSON.parse(rollupRead.stdout) as { statusCheckRollup?: unknown }
    const rollup = Array.isArray(parsed.statusCheckRollup) ? parsed.statusCheckRollup : []
    const targets = failingCheckTargets(rollup)
    if (targets.length === 0) return { checks: [], totalFailing: 0 }
    const runIds: string[] = []
    for (const target of targets.slice(0, MAX_FAILING_JOBS)) {
      if (target.runId && !runIds.includes(target.runId)) runIds.push(target.runId)
    }
    const logsByJob = new Map<string, string[]>()
    for (const runId of runIds) {
      const log = await ghText(["run", "view", runId, "--log-failed"], opts.worktreePath, RUN_LOG_TIMEOUT_MS)
      if (!log.ok) continue
      for (const [job, lines] of parseFailedRunLog(log.stdout)) if (!logsByJob.has(job)) logsByJob.set(job, lines)
    }
    return joinFailingChecks(targets, logsByJob)
  } catch (err) {
    logDaemonError("pr-failing-checks", err)
    return {
      checks: [],
      totalFailing: 0,
      unavailable: { reason: "gh_error", detail: err instanceof Error ? err.message : String(err) },
    }
  }
}
