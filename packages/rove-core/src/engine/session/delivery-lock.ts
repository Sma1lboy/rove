import path from "node:path"
import { LockfileError, acquire, release } from "@sma1lboy/rove-core/orchestrator/index/lockfile.ts"
import { defaultDeliveryLockDir } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"

const DELIVERY_LOCK_TIMEOUT_MS = 5_000
const DELIVERY_LOCK_RETRY_MS = 20

function lockFileName(key: string): string {
  return `${key.replace(/[^A-Za-z0-9._-]/g, "_")}.lock`
}

export function deliveryLockPath(key: string, lockDir = defaultDeliveryLockDir()): string {
  return path.join(lockDir, lockFileName(key))
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

export async function withDeliveryLock<T>(
  key: string,
  fn: () => Promise<T>,
  opts: { readonly lockDir?: string; readonly timeoutMs?: number; readonly required?: boolean } = {},
): Promise<T> {
  const lockPath = deliveryLockPath(key, opts.lockDir ?? defaultDeliveryLockDir())
  const deadline = Date.now() + (opts.timeoutMs ?? DELIVERY_LOCK_TIMEOUT_MS)
  let token: string | null = null
  for (;;) {
    try {
      token = await acquire(lockPath)
      break
    } catch (err) {
      if (!(err instanceof LockfileError) || Date.now() >= deadline) {
        if (opts.required) throw err
        break
      }
      await sleep(DELIVERY_LOCK_RETRY_MS)
    }
  }
  try {
    return await fn()
  } finally {
    if (token !== null) await release(lockPath, token).catch(() => {})
  }
}

export const withHostDelivery = <T>(key: string, work: () => Promise<T>): Promise<T> =>
  withDeliveryLock(key, work, { timeoutMs: 90_000, required: true })
