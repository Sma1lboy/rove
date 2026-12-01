import type { HostedSessionClient } from "@sma1lboy/rove-core/engine/hosted-session.ts"
import { ensurePtyHost } from "./pty-delivery.ts"
import { ApiError } from "./types.ts"

export function sessionFailed(
  taskId: string,
  message: string,
  hint: string,
  extra?: Record<string, unknown>,
): ApiError {
  return new ApiError(message, "SESSION_FAILED", {
    taskId,
    ...extra,
    hint,
    nextCommandArgs: ["api", "read-output", "--task-id", taskId, "--source", "terminal"],
  })
}

export async function ensureHostFor(taskId: string, hint: string): Promise<HostedSessionClient> {
  try {
    return await ensurePtyHost()
  } catch (error) {
    throw sessionFailed(
      taskId,
      `failed to start PTY host for ${taskId}: ${error instanceof Error ? error.message : String(error)}`,
      hint,
    )
  }
}
