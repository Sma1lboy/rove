import { spawn } from "node:child_process"

export interface SpawnDetachedOpts {
  onError?: (err: Error) => void
}

export function spawnDetached(cmd: string, args: readonly string[], opts: SpawnDetachedOpts = {}): boolean {
  try {
    const child = spawn(cmd, args, { detached: true, stdio: "ignore" })
    child.on("error", (err) => opts.onError?.(err))
    child.unref()
    return true
  } catch (err) {
    if (opts.onError && err instanceof Error) opts.onError(err)
    return false
  }
}
