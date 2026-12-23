import { errorWithHint, failedText } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { landPrText, landRefusalText } from "@sma1lboy/rove-core/lib/pure/land-refusal.ts"
import { publishedReposText } from "@sma1lboy/rove-core/lib/pure/repo-results.ts"
import type { LandPreflightResult, Published } from "@sma1lboy/rove-daemon/daemon/contracts/land-contracts.ts"

const STOPS_PUBLISH = new Set(["EMPTY_BRANCH", "EMPTY_BRANCH_DIRTY_WORKTREE", "MISSING_REF"])
const CHECK_WAIT_MS = 400

export interface PublishTaskDeps {
  readonly host: string
  readonly preflight: () => Promise<LandPreflightResult>
  readonly publish: () => Promise<Published>
  readonly confirm: (body: string) => Promise<boolean>
  readonly notifyInfo: (message: string) => void
  readonly notifyNeedsInput: (message: string) => void
  readonly notifyError: (message: string) => void
  readonly t: (key: string, params?: Record<string, string | number>) => string
}

export async function publishTaskAction(deps: PublishTaskDeps): Promise<boolean> {
  const { t, host } = deps
  const slow = setTimeout(() => deps.notifyInfo(t("worktrees.land.checking")), CHECK_WAIT_MS)
  try {
    const preflight = await deps.preflight().finally(() => clearTimeout(slow))
    const { branch } = preflight
    const count = preflight.repos?.length ?? 1
    const merged = count > 1 ? undefined : preflight.prs?.find((pr) => pr.state === "merged")
    if (merged?.newCommits === 0) {
      deps.notifyNeedsInput(landPrText(t, merged))
      return false
    }
    if (preflight.refusal && STOPS_PUBLISH.has(preflight.refusal)) {
      deps.notifyNeedsInput(landRefusalText(t, { ...preflight, refusal: preflight.refusal }, branch))
      return false
    }
    const open = count > 1 ? undefined : preflight.prs?.find((pr) => pr.state === "open")
    const notes = (preflight.prs ?? []).filter((pr) => pr.state !== "open").map((pr) => landPrText(t, pr))
    const ask = open
      ? t("worktrees.land.publishOpenBody", { branch, host, number: open.number ?? "?" })
      : count > 1
        ? t("worktrees.land.publishReposBody", { count, host })
        : t("worktrees.land.publishBody", { branch, host })
    if (!(await deps.confirm([ask, ...notes].join("\n\n")))) return false
    const done = await deps.publish()
    if (done.repos && done.repos.length > 1) {
      const { summary, lines, failed } = publishedReposText(t, done.repos)
      if (failed) deps.notifyNeedsInput([summary, ...lines].join("\n"))
      else deps.notifyInfo(summary)
    } else if (done.othersUnread)
      deps.notifyNeedsInput(
        [t("worktrees.land.publishedOthersUnread", { branch: done.branch, host }), done.pr?.url ?? done.prError ?? ""]
          .filter(Boolean)
          .join("\n"),
      )
    else if (done.pr)
      deps.notifyInfo(
        t("worktrees.land.published", { branch: done.branch, number: done.pr.url.split("/").at(-1) ?? "?" }),
      )
    else deps.notifyNeedsInput(t("worktrees.land.publishedNoPr", { branch: done.branch, reason: done.prError ?? "?" }))
    return true
  } catch (err) {
    deps.notifyError(failedText(err, errorWithHint(err), (error) => t("worktrees.land.publishFailed", { error })))
    console.error("[rove publish] failed:", err)
    return false
  }
}
