import { type CIFailingChecksRead, buildCIPromptForWorktree } from "@sma1lboy/rove-core/github/ci-prompt.ts"
import type { MutableRefObject } from "react"
import { useT } from "../i18n"

interface FixCITask {
  readonly branch: string
  readonly prNumber?: number
}

export type FixCIDeps = {
  worktree: string | null
  sendToEngineFn: MutableRefObject<((text: string) => void) | null>
  selectedWorktreeRef: { readonly current: string | null }
  notifyError: (message: string) => void
  t: (key: string, params?: Record<string, string | number>) => string
  getTask: (taskId: string) => FixCITask | null
  fetchChecks: (taskId: string) => Promise<CIFailingChecksRead>
  build?: typeof buildCIPromptForWorktree
}

function firstLine(detail: string): string {
  return (
    detail
      .split("\n")
      .find((line) => line.trim().length > 0)
      ?.trim() ?? detail.trim()
  )
}

export function fixCIAction(deps: FixCIDeps): (taskId: string) => Promise<void> {
  const build = deps.build ?? buildCIPromptForWorktree
  return async function fixCI(taskId: string): Promise<void> {
    const wt = deps.worktree
    const send = deps.sendToEngineFn.current
    const task = deps.getTask(taskId)
    if (!wt || !send || !task) return
    const { checks, totalFailing, unavailable } = await deps.fetchChecks(taskId)
    if (unavailable) {
      return deps.notifyError(deps.t("files.toast.ciChecksUnavailable", { detail: firstLine(unavailable.detail) }))
    }
    if (checks.length === 0) return deps.notifyError(deps.t("files.toast.ciNoFailingChecks"))
    const prompt = await build(wt, {
      branch: task.branch || "HEAD",
      ...(task.prNumber === undefined ? {} : { prNumber: task.prNumber }),
      checks,
      totalFailing,
    })
    if (deps.selectedWorktreeRef.current !== wt || deps.sendToEngineFn.current !== send) return
    send(prompt)
  }
}

let pendingFixCI: string | null = null

export function requestFixCI(taskId: string): void {
  pendingFixCI = taskId
}

export function takeFixCI(taskId: string | null): string | null {
  if (taskId === null || pendingFixCI !== taskId) return null
  pendingFixCI = null
  return taskId
}

export function useFixCI(args: Omit<FixCIDeps, "t" | "build">): (taskId: string) => Promise<void> {
  const t = useT()
  return fixCIAction({ ...args, t })
}
