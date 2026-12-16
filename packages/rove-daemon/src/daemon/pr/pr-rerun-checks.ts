import { logDaemonError, logDaemonInfo } from "../infra/crash-log.ts"
import { type PrChecksUnavailable, failingCheckTargets, ghText } from "./pr-failing-checks.ts"
import { PR_VIEW_TIMEOUT_MS } from "./pr-gh-runner.ts"

export interface PrRerunResult {
  readonly rerunRuns: number
  readonly external: number
  readonly refused?: string
  readonly unavailable?: PrChecksUnavailable
}

export async function rerunFailedChecks(opts: {
  readonly worktreePath: string
  readonly prNumber: number
}): Promise<PrRerunResult> {
  try {
    const rollupRead = await ghText(
      ["pr", "view", String(opts.prNumber), "--json", "statusCheckRollup"],
      opts.worktreePath,
      PR_VIEW_TIMEOUT_MS,
    )
    if (!rollupRead.ok) {
      logDaemonInfo("pr-rerun-checks", `gh could not read PR #${opts.prNumber}: ${rollupRead.detail}`)
      return { rerunRuns: 0, external: 0, unavailable: { reason: "gh_failed", detail: rollupRead.detail } }
    }
    const parsed = JSON.parse(rollupRead.stdout) as { statusCheckRollup?: unknown }
    const targets = failingCheckTargets(Array.isArray(parsed.statusCheckRollup) ? parsed.statusCheckRollup : [])
    const runIds = [...new Set(targets.flatMap((target) => (target.runId ? [target.runId] : [])))]
    const external = targets.filter((target) => target.runId === null).length
    let rerunRuns = 0
    let refused: string | undefined
    for (const runId of runIds) {
      const res = await ghText(["run", "rerun", runId, "--failed"], opts.worktreePath, PR_VIEW_TIMEOUT_MS)
      if (res.ok) rerunRuns++
      else {
        logDaemonInfo("pr-rerun-checks", `gh refused to re-run run ${runId} of PR #${opts.prNumber}: ${res.detail}`)
        refused ??= res.detail
      }
    }
    return { rerunRuns, external, ...(refused === undefined ? {} : { refused }) }
  } catch (err) {
    logDaemonError("pr-rerun-checks", err)
    return {
      rerunRuns: 0,
      external: 0,
      unavailable: { reason: "gh_error", detail: err instanceof Error ? err.message : String(err) },
    }
  }
}
