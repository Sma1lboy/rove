import { isUnlistedCheckout } from "@sma1lboy/rove-core/lib/pure/worktree-only.ts"
import { isUngrouped } from "@sma1lboy/rove-core/types/task-scratch.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { samePath } from "@sma1lboy/rove-daemon/path-identity.ts"

export function projectOf(task: Task): string | null {
  return isUngrouped(task) ? null : task.repo
}

export async function holdProjectPlace(
  store: {
    list(): readonly Task[]
    moveBlock(ids: readonly string[], anchorId: string, side: "before" | "after"): Promise<void>
  },
  task: Task,
): Promise<void> {
  if (projectOf(task) === null) return
  const tasks = store.list()
  const later = tasks
    .slice(tasks.findIndex((t) => t.id === task.id) + 1)
    .filter((t) => projectOf(t) !== null && samePath(t.repo, task.repo))
  if (later.length > 0)
    await store.moveBlock(
      later.map((t) => String(t.id)),
      String(task.id),
      "after",
    )
}

export function movePartition(tasks: readonly Task[], task: Task): string[] {
  return tasks
    .filter(
      (t) =>
        samePath(t.repo, task.repo) &&
        (t.pinned ?? false) === (task.pinned ?? false) &&
        (t.archived ?? false) === (task.archived ?? false) &&
        (t.id === task.id || !isUnlistedCheckout(t)),
    )
    .map((t) => String(t.id))
}
