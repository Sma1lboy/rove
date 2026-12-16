import { existsSync, renameSync, statSync } from "node:fs"

export const DEFAULT_LOG_ROTATE_CAP_BYTES = 10 * 1024 * 1024

export function shouldRotateLog(sizeBytes: number, capBytes: number = DEFAULT_LOG_ROTATE_CAP_BYTES): boolean {
  return sizeBytes > capBytes
}

export function rotateLogIfNeeded(path: string, capBytes: number = DEFAULT_LOG_ROTATE_CAP_BYTES): void {
  try {
    if (!existsSync(path)) return
    const { size } = statSync(path)
    if (!shouldRotateLog(size, capBytes)) return
    renameSync(path, `${path}.old`)
  } catch {}
}
