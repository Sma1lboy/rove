import type { BinaryStatus } from "@sma1lboy/rove-core/engine/routing/account-detect.ts"
import {
  describeAccount,
  detectEngineStatuses,
  probeableEngineIds,
  summarizeEngines,
} from "@sma1lboy/rove-core/engine/routing/engine-status.ts"
import { withEngineVersions } from "@sma1lboy/rove-core/engine/routing/engine-version.ts"

export interface GitProbeResult {
  readonly line: string
  readonly found: boolean
}

export interface EngineProbeResult {
  readonly lines: string[]
  readonly anyUsable: boolean
  readonly signedOut: readonly string[]
}

export async function probeGit(): Promise<GitProbeResult> {
  try {
    const proc = Bun.spawn(["git", "--version"], {
      env: process.env,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "ignore",
    })
    const text = (await new Response(proc.stdout).text()).trim()
    if ((await proc.exited) === 0 && text) return { line: `git:      ✓ ${text}`, found: true }
  } catch {}
  return { line: "git:      ✗ not found on PATH", found: false }
}

function binaryLabel(binary: BinaryStatus): string {
  return binary.found ? `✓ ${binary.path}` : `✗ ${binary.error}`
}

export async function probeEngines(): Promise<EngineProbeResult> {
  const statuses = await withEngineVersions(await detectEngineStatuses(await probeableEngineIds()))
  const lines = ["engines:"]
  for (const status of statuses) {
    const account = describeAccount(status.account)
    const name = `${status.vendor.padEnd(7)} `
    const version = status.version ? ` (${status.version})` : ""
    lines.push(`  ${name}${binaryLabel(status.binary)}${version}${status.binary.found ? ` — ${account}` : ""}`)
    if (status.accountError) lines.push(`          ⚠ ${status.accountError}`)
  }
  const { usable, signedOut } = summarizeEngines(statuses)
  return { lines, anyUsable: usable.length > 0, signedOut }
}
