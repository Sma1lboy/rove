import path from "node:path"
import { engineEntry } from "@sma1lboy/rove-core/engine/core/registry.ts"
import type { BinaryStatus } from "@sma1lboy/rove-core/engine/routing/account-detect.ts"
import type { EngineStatus } from "@sma1lboy/rove-core/engine/routing/engine-status.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { type VersionRunner, parseVersionOutput, runVersionCommand } from "./version-command.ts"

export { type VersionRunner, parseVersionOutput, runVersionCommand }

export async function readEngineVersion(
  vendor: VendorId,
  binary: BinaryStatus,
  run: VersionRunner = runVersionCommand,
): Promise<string | null> {
  if (!binary.found) return null
  const entry = engineEntry(vendor)
  const own = entry.defaultCommand[0]
  if (!entry.versionArgs || !own) return null
  if (path.basename(binary.path) !== path.basename(own)) return null
  const output = await run(binary.path, entry.versionArgs).catch(() => null)
  return output === null ? null : parseVersionOutput(output)
}

export function withEngineVersions(
  statuses: readonly EngineStatus[],
  run: VersionRunner = runVersionCommand,
): Promise<EngineStatus[]> {
  return Promise.all(
    statuses.map(async (status) => {
      const version = await readEngineVersion(status.vendor, status.binary, run)
      return version ? { ...status, version } : status
    }),
  )
}
