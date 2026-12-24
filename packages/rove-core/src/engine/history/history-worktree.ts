import { samePath } from "@sma1lboy/rove-daemon/path-identity.ts"
import { realPathOrSelf } from "../../lib/node/real-path.ts"

export const recordedWorktreePaths = (worktree: string): readonly string[] => [
  ...new Set([worktree, realPathOrSelf(worktree)]),
]

export function historyWorktree(worktree: string): (recorded: string | undefined) => boolean {
  const paths = worktree ? recordedWorktreePaths(worktree) : []
  return (recorded) => paths.some((path) => samePath(recorded, path))
}
