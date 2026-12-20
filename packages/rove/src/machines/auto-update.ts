import type { MachineStatus } from "@sma1lboy/rove-client/machines/hub.ts"
import type { ReadableState } from "@sma1lboy/rove-core/lib/external-store.ts"
import { machineDaemonSocket } from "@sma1lboy/rove-core/machines/forward.ts"
import { type MachineEntry, isRelayMachine, listMachines } from "@sma1lboy/rove-core/machines/registry.ts"
import { type UpgradeResult, upgradeMachine } from "@sma1lboy/rove-core/machines/upgrade.ts"
import { isWindowsMachine } from "@sma1lboy/rove-core/machines/windows-remote.ts"
import { loadStateFile } from "@sma1lboy/rove-core/state/store.ts"
import { preferredReleaseChannel } from "@sma1lboy/rove-core/state/update-channel.ts"
import { CURRENT_VERSION, checkLatestVersion, isNewerSemver } from "@sma1lboy/rove-core/version.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client"
import { logDaemonInfo } from "@sma1lboy/rove-daemon/daemon/crash-log"

export const MACHINES_AUTO_UPDATE_KEY = "machines.autoUpdate"

export interface AutoUpdateDeps {
  readonly hubVersion: string
  readonly enabled: () => boolean
  readonly head: () => Promise<string | null>
  readonly entryOf: (alias: string) => MachineEntry | undefined
  readonly busy: (entry: MachineEntry) => Promise<boolean>
  readonly upgrade: (entry: MachineEntry) => Promise<UpgradeResult>
  readonly log: (line: string) => void
  readonly retryMs: number
}

const DEFAULTS: AutoUpdateDeps = {
  hubVersion: CURRENT_VERSION,
  enabled: () => loadStateFile()[MACHINES_AUTO_UPDATE_KEY] !== false,
  head: async () => (await checkLatestVersion({ force: true, channel: preferredReleaseChannel() }))?.latest ?? null,
  entryOf: (alias) => listMachines().find((m) => m.alias === alias),
  busy: async (entry) => {
    const socketPath = await machineDaemonSocket(entry)
    if (!socketPath) return true
    const client = new RoveDaemonClient(socketPath)
    try {
      return ((await client.request<{ invoking?: number }>("daemon.status")).invoking ?? 0) > 0
    } catch {
      return true
    } finally {
      client.close()
    }
  },
  upgrade: upgradeMachine,
  log: (line) => logDaemonInfo("machines", line),
  retryMs: 60_000,
}

export function startMachineAutoUpdate(
  machines: ReadableState<readonly MachineStatus[]>,
  overrides: Partial<AutoUpdateDeps> = {},
): () => void {
  const deps = { ...DEFAULTS, ...overrides }
  const tried = new Set<string>()
  const running = new Set<string>()
  let retry: ReturnType<typeof setTimeout> | null = null

  const attempt = async (alias: string, version: string): Promise<void> => {
    const key = `${alias}@${version}`
    const entry = deps.entryOf(alias)
    // a relay-paired machine has no SSH to run `rove update` through: it updates itself
    if (!entry || isWindowsMachine(entry) || isRelayMachine(entry)) return void tried.add(key)
    const head = await deps.head()
    if (!head || !isNewerSemver(head, version)) return void tried.add(key)
    if (await deps.busy(entry)) {
      retry ??= setTimeout(() => {
        retry = null
        look()
      }, deps.retryMs)
      return
    }
    tried.add(key)
    const done = await deps.upgrade(entry)
    deps.log(
      done.changed
        ? `${alias} updated: ${done.from ?? "?"} → ${done.to ?? "?"}`
        : `${alias} had nothing newer to install`,
    )
  }

  const look = (): void => {
    if (!deps.enabled()) return
    for (const row of machines.get()) {
      if (row.state !== "online" || !row.version || row.duplicateOf) continue
      if (!isNewerSemver(deps.hubVersion, row.version)) continue
      if (tried.has(`${row.alias}@${row.version}`) || running.has(row.alias)) continue
      running.add(row.alias)
      attempt(row.alias, row.version)
        .catch((err: unknown) =>
          deps.log(`${row.alias} auto-update failed: ${err instanceof Error ? err.message : err}`),
        )
        .finally(() => running.delete(row.alias))
    }
  }

  const stop = machines.subscribe(look)
  look()
  return () => {
    stop()
    if (retry) clearTimeout(retry)
  }
}
