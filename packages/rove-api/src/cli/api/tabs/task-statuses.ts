import type { TaskStatus } from "@sma1lboy/rove-core/types/task.ts"

export const TASK_STATUSES: readonly TaskStatus[] = ["backlog", "in_progress", "in_review", "done", "canceled", "error"]
