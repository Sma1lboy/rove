import { stat } from "node:fs/promises"
import type { VendorId } from "../contracts/contracts.ts"
import type { DaemonRuntimeAdapter } from "../runtime/runtime.ts"
import type { ActivityLiveness } from "./activity-registry.ts"

export interface LivenessTaskLookup {
  getTask(taskId: string): { worktreePath?: string; vendor?: VendorId } | undefined
}

export type LivenessRuntime = Pick<DaemonRuntimeAdapter, "createEngineTurnDetector" | "defaultTaskVendor">

export async function readActivityLiveness(
  orch: LivenessTaskLookup,
  runtime: LivenessRuntime,
  taskId: string,
  reportedVendor?: string,
  transcriptPath?: string,
): Promise<ActivityLiveness | undefined> {
  const task = orch.getTask(taskId)
  if (!task?.worktreePath) return undefined
  if (!transcriptPath) return { unknown: true }
  const vendor = (reportedVendor as VendorId | undefined) ?? task.vendor ?? runtime.defaultTaskVendor
  const detector = runtime.createEngineTurnDetector(vendor)
  if (!detector?.supportsCompletionMarkers()) {
    try {
      const file = await stat(transcriptPath)
      return file.isFile() ? { mtimeMs: file.mtimeMs } : { unknown: true }
    } catch {
      return { unknown: true }
    }
  }
  try {
    const scoped = await detector.latestActivityInFile(transcriptPath)
    if (!scoped) return { unknown: true }
    const toolOpen = (await detector.toolCallOpen?.(transcriptPath).catch(() => false)) ?? false
    return {
      ...(scoped.mtimeMs > 0 ? { mtimeMs: scoped.mtimeMs } : {}),
      ...(scoped.marker ? { completedAt: scoped.marker.timestampMs } : {}),
      ...(toolOpen ? { toolOpen } : {}),
    }
  } catch {
    return { unknown: true }
  }
}
