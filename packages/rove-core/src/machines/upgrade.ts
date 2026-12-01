import { discoverMachine, remoteRove, runOnMachine } from "@sma1lboy/rove-core/machines/discover.ts"
import type { MachineEntry } from "@sma1lboy/rove-core/machines/registry.ts"
import { preferredReleaseChannel } from "@sma1lboy/rove-core/state/update-channel.ts"

export interface UpgradeResult {
  readonly alias: string
  readonly from: string | null
  readonly to: string | null
  readonly changed: boolean
}

export interface UpgradeDeps {
  readonly version: (entry: MachineEntry) => Promise<string | null>
  readonly installed: (entry: MachineEntry) => Promise<string | null>
  readonly run: (entry: MachineEntry, args: readonly string[], timeoutMs: number) => Promise<RemoteRun>
  readonly channel: () => string
}

interface RemoteRun {
  readonly exitCode: number
  readonly stdout: string
  readonly stderr: string
}

const DEFAULTS: UpgradeDeps = {
  version: async (entry) => {
    const found = await discoverMachine(entry.alias, entry)
    return found.ok ? found.status.roveVersion || null : null
  },
  installed: async (entry) => {
    const out = await runOnMachine(entry.alias, entry, remoteRove(entry.roveBin, ["--version"]), { timeoutMs: 30_000 })
    return /\b(\d+\.\d+\.\d+\S*)/.exec(out.stdout)?.[1] ?? null
  },
  run: (entry, args, timeoutMs) => runOnMachine(entry.alias, entry, remoteRove(entry.roveBin, args), { timeoutMs }),
  channel: preferredReleaseChannel,
}

const lastLines = (run: RemoteRun): string =>
  `${run.stdout}\n${run.stderr}`.trim().split("\n").slice(-6).join("\n") || `exit ${run.exitCode}`

export async function upgradeMachine(
  entry: MachineEntry,
  overrides: Partial<UpgradeDeps> = {},
): Promise<UpgradeResult> {
  const deps = { ...DEFAULTS, ...overrides }
  const { alias } = entry
  const from = await deps.version(entry)
  const install = await deps.run(entry, ["update", "--channel", deps.channel()], 600_000)
  if (install.exitCode !== 0) throw new Error(`rove update on ${alias} failed:\n${lastLines(install)}`)
  if (from !== null && (await deps.installed(entry)) === from) return { alias, from, to: from, changed: false }
  const restart = await deps.run(entry, ["daemon", "restart"], 60_000)
  if (restart.exitCode !== 0) {
    throw new Error(`${alias} installed the update but its daemon did not restart:\n${lastLines(restart)}`)
  }
  const to = await deps.version(entry)
  return { alias, from, to, changed: to !== null && to !== from }
}
