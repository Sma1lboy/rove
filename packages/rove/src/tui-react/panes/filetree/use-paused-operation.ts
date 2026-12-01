import { useMemo } from "react"
import { type PausedGitOperation, pausedGitOperation } from "../../../tui/ops/conflict-prompt"

export function usePausedOperation(
  worktreePath: string | null,
  remote: boolean,
  refreshKey: unknown,
): PausedGitOperation | null {
  // biome-ignore lint/correctness/useExhaustiveDependencies: refreshKey is the re-read trigger, not an input.
  return useMemo(
    () => (worktreePath == null || remote ? null : pausedGitOperation(worktreePath)),
    [worktreePath, remote, refreshKey],
  )
}
