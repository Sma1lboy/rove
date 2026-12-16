export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly data?: Record<string, unknown>,
  ) {
    super(message)
  }
}

export const TASK_ARCHIVED = "TASK_ARCHIVED"

export function taskArchivedError(taskId: string): ApiError {
  return new ApiError(`task ${taskId} is archived; nothing was sent or started`, TASK_ARCHIVED, {
    taskId,
    hint: `unarchive it first: rove api unarchive --task-id ${taskId}`,
    nextCommandArgs: ["api", "unarchive", "--task-id", taskId],
  })
}
