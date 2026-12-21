import { basename } from "node:path"
import { roveCliInvocation } from "@sma1lboy/rove-core/lib/node/process/invocation.ts"
import { spawnDetached } from "@sma1lboy/rove-core/lib/node/process/spawn-detached.ts"
import { findFileHandler } from "@sma1lboy/rove-daemon/mods/settings-env.ts"

export function tryModFileOpen(absPath: string): boolean {
  let handler: { qualifiedAction: string } | null = null
  try {
    handler = findFileHandler(basename(absPath))
  } catch {
    return false
  }
  if (!handler) return false
  const [cmd, ...rest] = [...roveCliInvocation(), "mod", "action", "invoke", handler.qualifiedAction, absPath]
  return spawnDetached(cmd as string, rest, {
    onError: (err) => console.warn(`[rove/mods] ${handler?.qualifiedAction}: ${String(err)}`),
  })
}
