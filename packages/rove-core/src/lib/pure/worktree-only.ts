export function isUnlistedCheckout(task: { readonly worktreeOnly?: boolean }): boolean {
  return task.worktreeOnly === true
}
