import { buildPRPrompt, gatherPRPromptState } from "@sma1lboy/rove-core/github/pr-prompt.ts"
import type { MutableRefObject } from "react"
import { useT } from "../../i18n"

export type CreatePRDeps = {
  worktree: string | null
  sendToEngineFn: MutableRefObject<((text: string) => void) | null>
  selectedWorktreeRef: { readonly current: string | null }
  notifyError: (message: string) => void
  reposNote?: () => string
  t: (key: string, params?: Record<string, string | number>) => string
  gather?: typeof gatherPRPromptState
  build?: typeof buildPRPrompt
}

export function createPRAction(deps: CreatePRDeps): () => Promise<void> {
  const gather = deps.gather ?? gatherPRPromptState
  const build = deps.build ?? buildPRPrompt
  return async function createPR(): Promise<void> {
    const wt = deps.worktree
    const send = deps.sendToEngineFn.current
    if (!wt || !send) return
    const state = await gather(wt)
    if (state.branch === state.targetBranch)
      return deps.notifyError(deps.t("files.toast.prOnTargetBranch", { branch: state.branch }))
    const prompt = await build(wt, state)
    if (deps.selectedWorktreeRef.current !== wt || deps.sendToEngineFn.current !== send) return
    send(prompt + (deps.reposNote?.() ?? ""))
  }
}

let pendingCreatePR: string | null = null

export function requestCreatePR(taskId: string): void {
  pendingCreatePR = taskId
}

export function takeCreatePR(taskId: string | null): boolean {
  if (taskId === null || pendingCreatePR !== taskId) return false
  pendingCreatePR = null
  return true
}

export function useCreatePR(args: Omit<CreatePRDeps, "t" | "gather" | "build">): () => Promise<void> {
  const t = useT()
  return createPRAction({ ...args, t })
}
