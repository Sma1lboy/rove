import fs from "node:fs/promises"
import { workspaceCapabilities } from "../../workspace.ts"
import type { DaemonTask } from "../contracts/contracts.ts"
import type { NoticeEventPayload } from "../contracts/protocol.ts"
import { startTicker } from "../runtime/ticker.ts"
import { trackedWorktreePaths } from "./worktree-changes-collector.ts"

const GIB = 1024 ** 3
export const LOW_DISK_BYTES = 5 * GIB
export const LOW_DISK_RECOVER_BYTES = 8 * GIB
export const LOW_DISK_REPEAT_MS = 6 * 60 * 60 * 1000
export const DEFAULT_LOW_DISK_TICK_MS = 5 * 60 * 1000

export interface DiskReading {
  readonly device: number
  readonly freeBytes: number
}

export interface LowDiskDeps {
  listTasks(): readonly DaemonTask[]
  readDisk(path: string): Promise<DiskReading | null>
  publish(notice: NoticeEventPayload): void
  now(): number
}

export async function readDisk(path: string): Promise<DiskReading | null> {
  try {
    const [st, fsInfo] = await Promise.all([fs.stat(path), fs.statfs(path)])
    return { device: st.dev, freeBytes: fsInfo.bavail * fsInfo.bsize }
  } catch {
    return null
  }
}

function formatGb(bytes: number): string {
  return `${(bytes / GIB).toFixed(1)} GB`
}

export function createLowDiskCheck(deps: LowDiskDeps): () => Promise<void> {
  const notifiedAt = new Map<number, number>()
  return async () => {
    const owned = deps.listTasks().filter((task) => !task.deletion && workspaceCapabilities(task).ownsDirectory)
    const disks = new Map<number, { freeBytes: number; worktrees: number }>()
    for (const path of trackedWorktreePaths(owned).keys()) {
      const reading = await deps.readDisk(path)
      if (!reading) continue
      const disk = disks.get(reading.device)
      if (disk) disk.worktrees++
      else disks.set(reading.device, { freeBytes: reading.freeBytes, worktrees: 1 })
    }
    const now = deps.now()
    for (const [device, disk] of disks) {
      if (disk.freeBytes >= LOW_DISK_RECOVER_BYTES) notifiedAt.delete(device)
      if (disk.freeBytes >= LOW_DISK_BYTES) continue
      const last = notifiedAt.get(device)
      if (last !== undefined && now - last < LOW_DISK_REPEAT_MS) continue
      notifiedAt.set(device, now)
      const count = disk.worktrees === 1 ? "1 task worktree is" : `${disk.worktrees} task worktrees are`
      deps.publish({
        title: `Low disk space: ${formatGb(disk.freeBytes)} free`,
        body: `${count} on this disk. \`rove api worktree-reclaim --merged --dry-run\` lists finished ones to free.`,
        kind: "needs_input",
        at: now,
        source: "low-disk",
      })
    }
  }
}

export function startLowDiskWatch(deps: LowDiskDeps, tickMs: number, gate: () => boolean): () => Promise<void> {
  return startTicker({ name: "low-disk", tickMs, gate, immediate: true, run: createLowDiskCheck(deps) })
}
