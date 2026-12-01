import { basename } from "node:path"
import { roveCliInvocation } from "@sma1lboy/rove-core/lib/invocation.ts"
import { spawnDetached } from "@sma1lboy/rove-core/lib/spawn-detached.ts"
import { findFileHandler } from "@sma1lboy/rove-daemon/plugins/settings-env"

export function tryPluginFileOpen(absPath: string): boolean {
  let handler: { qualifiedAction: string } | null = null
  try {
    handler = findFileHandler(basename(absPath))
  } catch {
    return false
  }
  if (!handler) return false
  const [cmd, ...rest] = [...roveCliInvocation(), "plugin", "action", "invoke", handler.qualifiedAction, absPath]
  return spawnDetached(cmd as string, rest, {
    onError: (err) => console.warn(`[rove/plugins] ${handler?.qualifiedAction}: ${String(err)}`),
  })
}
