import { useMemo } from "react"
import { type PausedGitOperation, pausedGitOperation } from "../../../tui/ops/conflict-prompt"

/** Re-read on every `refreshKey` change; a few stat calls, cheap enough for render. */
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
