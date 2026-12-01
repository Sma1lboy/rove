import { loadStateFile } from "@sma1lboy/rove-core/state/store.ts"

export const WORKTREE_DELETE_BRANCH_KEY = "worktree.deleteBranch"

export function isDeleteBranchOnTaskDeleteEnabled(): boolean {
  return loadStateFile()[WORKTREE_DELETE_BRANCH_KEY] === true
}
