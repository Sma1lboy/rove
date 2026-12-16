import { copyFileSync } from "node:fs"
import { logDaemonError } from "../infra/crash-log.ts"

export function salvageUnreadable(path: string, subsystem: string, err: unknown): void {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-")
  const copy = `${path}.corrupt-${stamp}`
  try {
    copyFileSync(path, copy)
    logDaemonError(subsystem, new Error(`${String(err)} — unreadable file kept as ${copy}`))
  } catch (copyErr) {
    logDaemonError(subsystem, new Error(`${String(err)} — and it could not be copied aside: ${String(copyErr)}`))
  }
}
