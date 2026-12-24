export * from "@sma1lboy/rove-daemon/daemon/infra/lockfile.ts"
import { LockfileError, acquire } from "@sma1lboy/rove-daemon/daemon/infra/lockfile.ts"

const LOCK_RETRY_DELAY_MS = 25
const LOCK_MAX_WAIT_MS = 5_000

export async function acquireWithRetry(lockPath: string): Promise<string> {
  const deadline = Date.now() + LOCK_MAX_WAIT_MS
  for (;;) {
    try {
      return await acquire(lockPath)
    } catch (err) {
      if (!(err instanceof LockfileError) || Date.now() >= deadline) throw err
      await new Promise((resolve) => setTimeout(resolve, LOCK_RETRY_DELAY_MS))
    }
  }
}
