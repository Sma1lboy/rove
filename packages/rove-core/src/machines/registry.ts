import { ApiError } from "../lib/pure/api-error.ts"
import type { RemoteAuthConfig } from "../state/repos/remote-repos.ts"
import { type StateSnapshot, loadStateFile, updateStateFile } from "../state/store.ts"
import type { SandboxProvider } from "./sandboxes/types.ts"

const LOCAL_MACHINE_ID = "local"

export interface MachineConfig {
  readonly host: string
  readonly user?: string
  readonly port?: number
  readonly auth: RemoteAuthConfig
  readonly identity?: MachineIdentity
  readonly sockets?: { readonly daemon: string; readonly pty: string }
  readonly roveBin?: string
  readonly loginPath?: string
  readonly relayPreamble?: boolean
  readonly label?: string
  readonly strictHostKey?: true
  readonly checkedAt?: string
  readonly addedAt?: string
  readonly mcp?: readonly MachineMcp[]
  readonly sandbox?: MachineSandbox
  readonly relay?: MachineRelay
}

export interface MachineRelay {
  readonly id: string
  readonly server: string
  readonly hostName: string
}

export function isRelayMachine(config: Pick<MachineConfig, "relay">): boolean {
  return config.relay !== undefined
}

export function refuseSshOnRelay(config: Pick<MachineConfig, "relay">, what = "this"): void {
  if (!config.relay) return
  throw new ApiError(
    `${what} needs SSH, and this machine is paired through the Rove relay (no SSH to ${config.relay.hostName})`,
    "MACHINE_RELAY_NO_SSH",
    {
      hint: "do this on that machine itself; sessions and commands reach it through the relay (`rove api add --machine <alias>`, `rove machine exec <alias> <command>`)",
    },
  )
}

export interface MachineSandbox {
  readonly provider: SandboxProvider
  readonly id: string
  readonly owner?: string
  readonly ownerRemote?: string
  readonly closeFailed?: string
}

export interface MachineMcp {
  readonly name: string
  readonly url: string
}

export interface MachineIdentity {
  readonly hostname: string
  readonly homeDir: string
  readonly daemonPid: number
}

export type MachineEntry = { readonly alias: string } & MachineConfig

const ALIAS_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

export function isValidMachineAlias(alias: string): boolean {
  return alias !== LOCAL_MACHINE_ID && alias.length <= 64 && ALIAS_RE.test(alias)
}

const UNSAFE_IN_TARGET = /^-|[\s\p{Cc}]/u

export function parseSshTarget(target: string): { host: string; user?: string; port?: number } | null {
  const trimmed = target.trim()
  if (!trimmed) return null
  const at = trimmed.lastIndexOf("@")
  const user = at >= 0 ? trimmed.slice(0, at) : undefined
  const rest = at >= 0 ? trimmed.slice(at + 1) : trimmed
  if (at >= 0 && !user) return null
  const bracketed = /^\[([^\]]+)\](?::(\d{1,5}))?$/.exec(rest)
  const portMatch = bracketed ? null : /^([^:]*):(\d{1,5})$/.exec(rest)
  const host = bracketed ? (bracketed[1] ?? "") : portMatch ? (portMatch[1] ?? "") : rest
  const rawPort = bracketed ? bracketed[2] : portMatch?.[2]
  const port = rawPort ? Number(rawPort) : undefined
  if (!host || UNSAFE_IN_TARGET.test(host) || (user && UNSAFE_IN_TARGET.test(user))) return null
  if (port !== undefined && (port < 1 || port > 65535)) return null
  return { host, ...(user ? { user } : {}), ...(port ? { port } : {}) }
}

export function defaultMachineAlias(args: {
  readonly typedHost: string
  readonly typedUser?: string
  readonly port?: number
  readonly remoteHostname?: string
}): string {
  const bare = !args.typedUser && args.port === undefined && !isIpLiteral(args.typedHost)
  const source = bare ? args.typedHost : args.remoteHostname || args.typedHost
  return sanitizeAlias(source)
}

function isIpLiteral(host: string): boolean {
  return host.includes(":") || /^\d{1,3}(\.\d{1,3}){3}$/.test(host)
}

export function sanitizeAlias(raw: string): string {
  const base = raw.split(".")[0] ?? raw
  return base.replace(/[^A-Za-z0-9._-]/g, "-").slice(0, 64)
}

export function freeMachineAlias(base: string): string {
  if (!getMachine(base)) return base
  for (let n = 2; ; n++) if (!getMachine(`${base}-${n}`)) return `${base}-${n}`
}

export function sshTargetOf(config: MachineConfig): string {
  refuseSshOnRelay(config)
  return config.user ? `${config.user}@${config.host}` : config.host
}

export function readMachines(state: StateSnapshot): Record<string, MachineConfig> {
  const raw = state.machines
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {}
  return raw as Record<string, MachineConfig>
}

export function listMachines(): MachineEntry[] {
  const machines = readMachines(loadStateFile())
  return Object.entries(machines).map(([alias, config]) => ({ alias, ...config }))
}

export function getMachine(alias: string): MachineConfig | null {
  return readMachines(loadStateFile())[alias] ?? null
}

export function addMachine(alias: string, config: MachineConfig): { added: boolean } {
  let added = false
  updateStateFile((state) => {
    const machines = { ...readMachines(state) }
    added = machines[alias] === undefined
    const kept = config.mcp ?? machines[alias]?.mcp
    machines[alias] = {
      ...config,
      addedAt: config.addedAt ?? machines[alias]?.addedAt ?? new Date().toISOString(),
      ...(kept ? { mcp: kept } : {}),
    }
    state.machines = machines
    return undefined
  })
  return { added }
}

export function updateMachine(alias: string, patch: Partial<MachineConfig>): void {
  updateStateFile((state) => {
    const machines = { ...readMachines(state) }
    const existing = machines[alias]
    if (!existing) return false
    machines[alias] = { ...existing, ...patch }
    state.machines = machines
    return undefined
  })
}

export function setMachineIdentity(alias: string, identity: MachineIdentity): void {
  updateMachine(alias, { identity })
}

export function removeMachine(alias: string): boolean {
  let removed = false
  updateStateFile((state) => {
    const machines = { ...readMachines(state) }
    removed = machines[alias] !== undefined
    if (!removed) return false
    delete machines[alias]
    state.machines = machines
    return undefined
  })
  return removed
}

export function dedupeMachines(entries: readonly MachineEntry[]): MachineEntry[] {
  const kept: MachineEntry[] = []
  const seen: MachineIdentity[] = []
  for (const entry of entries) {
    const identity = entry.identity
    if (identity) {
      if (seen.some((other) => sameMachine(other, identity))) continue
      seen.push(identity)
    }
    kept.push(entry)
  }
  return kept
}

function sameMachine(a: MachineIdentity, b: MachineIdentity): boolean {
  return a.hostname === b.hostname && a.homeDir === b.homeDir && a.daemonPid === b.daemonPid
}

export function duplicateAliasOf(
  machines: Readonly<Record<string, MachineConfig>>,
  self: string,
  identity: MachineIdentity,
): string | null {
  for (const [alias, config] of Object.entries(machines)) {
    if (alias === self) continue
    const other = config.identity
    if (!other) continue
    if (
      other.hostname === identity.hostname &&
      other.homeDir === identity.homeDir &&
      other.daemonPid === identity.daemonPid
    ) {
      return alias
    }
  }
  return null
}
