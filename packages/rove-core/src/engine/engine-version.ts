import { spawn } from "node:child_process"
import path from "node:path"
import type { BinaryStatus } from "@sma1lboy/rove-core/engine/account-detect.ts"
import type { EngineStatus } from "@sma1lboy/rove-core/engine/engine-status.ts"
import { engineEntry } from "@sma1lboy/rove-core/engine/registry.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"

const VERSION_PROBE_MS = 3000
const MAX_OUTPUT = 4096

export type VersionRunner = (bin: string, args: readonly string[]) => Promise<string | null>

export function parseVersionOutput(output: string): string | null {
  return /\b\d+(?:\.\d+)+(?:-[0-9A-Za-z.]+)?\b/.exec(output)?.[0] ?? null
}

export const runVersionCommand: VersionRunner = (bin, args) =>
  new Promise((resolve) => {
    let out = ""
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(bin, [...args], { stdio: ["ignore", "pipe", "ignore"] })
    } catch {
      return resolve(null)
    }
    const timer = setTimeout(() => child.kill("SIGKILL"), VERSION_PROBE_MS)
    child.stdout?.on("data", (b: Buffer) => {
      if (out.length < MAX_OUTPUT) out += b.toString()
    })
    child.on("error", () => {
      clearTimeout(timer)
      resolve(null)
    })
    child.on("close", (code) => {
      clearTimeout(timer)
      resolve(code === 0 ? out : null)
    })
  })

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
