import { hostname } from "node:os"
import { discoverReason } from "@sma1lboy/rove-client/machines/hub.ts"
import type { MachineReason } from "@sma1lboy/rove-client/machines/hub.ts"
import { homeDir } from "@sma1lboy/rove-core/env.ts"
import { runAsync } from "@sma1lboy/rove-core/lib/node/process/run-async.ts"
import { quoteShellArgv } from "@sma1lboy/rove-core/lib/pure/shell-command.ts"
import { checkHostKey } from "@sma1lboy/rove-core/machines/add/host-key.ts"
import { fixesFor, hubKeyFix } from "@sma1lboy/rove-core/machines/add/setup.ts"
import {
  type DiscoverFailure,
  type DiscoverResult,
  discoverMachine,
  learnedFrom,
  runOnMachine,
} from "@sma1lboy/rove-core/machines/discover.ts"
import {
  type MachineConfig,
  type MachineEntry,
  addMachine,
  defaultMachineAlias,
  duplicateAliasOf,
  freeMachineAlias,
  isValidMachineAlias,
  parseSshTarget,
  readMachines,
  sshTargetOf,
  updateMachine,
} from "@sma1lboy/rove-core/machines/registry.ts"
import { hubKeyPath } from "@sma1lboy/rove-core/machines/ssh-args.ts"
import { windowsAuthorizeKeySteps } from "@sma1lboy/rove-core/machines/windows-remote.ts"
import { loadStateFile } from "@sma1lboy/rove-core/state/store.ts"

export const MACHINE_FIXES = ["install-rove", "update-rove"] as const
export type MachineFix = (typeof MACHINE_FIXES)[number]

export type ConnectReason = MachineReason | "bad-address" | "host-key-mismatch" | "this-machine"

export type ConnectStep =
  | { readonly step: "added"; readonly alias: string; readonly version: string | null; readonly already?: true }
  | { readonly step: "host-key"; readonly target: string; readonly fingerprints: readonly string[] }
  | {
      readonly step: "failed"
      readonly target: string
      readonly reason: ConnectReason
      readonly fix?: { readonly id: MachineFix; readonly runs: string }
      readonly command?: { readonly on: "here" | "there"; readonly text: string }
      readonly detail?: string
    }

export interface ConnectRequest {
  readonly target: { readonly config: MachineConfig; readonly known?: MachineEntry }
  readonly trust?: readonly string[]
  readonly fix?: MachineFix
  readonly ownDaemonPid?: () => Promise<number | undefined>
}

export interface ConnectDeps {
  readonly checkHostKey: typeof checkHostKey
  readonly discover: typeof discoverMachine
  readonly run: typeof runOnMachine
  readonly exec: typeof runAsync
}

const DEPS: ConnectDeps = { checkHostKey, discover: discoverMachine, run: runOnMachine, exec: runAsync }

const HOST = /^[\p{L}\p{N}_:][\p{L}\p{N}_.:%-]*$/u
const USER = /^[\p{L}\p{N}_][\p{L}\p{N}_.@+$\\-]*$/u
const FIX_TIMEOUT_MS = 600_000
const DETAIL_MAX = 600
const UNSHARED = { sshFlags: [] } as const

export function addressConfig(target: string): MachineConfig | null {
  const parsed = parseSshTarget(target)
  if (!parsed || !HOST.test(parsed.host) || (parsed.user !== undefined && !USER.test(parsed.user))) return null
  return { ...parsed, auth: { kind: "key" }, strictHostKey: true }
}

const tail = (text: string): string => text.trim().slice(-DETAIL_MAX)

async function loginCommand(config: MachineConfig, windows: boolean, exec: ConnectDeps["exec"]) {
  const keyPath = (config.auth.kind === "key" && config.auth.keyPath) || hubKeyPath()
  const pub = Bun.file(`${keyPath}.pub`)
  if (!(await pub.exists())) {
    if (keyPath !== hubKeyPath()) return undefined
    const fix = hubKeyFix(keyPath)
    if (fix.kind === "manual") return undefined
    const [bin = "ssh-keygen", ...args] = fix.argv()
    if (!(await exec(bin, args, { timeoutMs: 30_000 })).ok) return undefined
  }
  if (windows) return { on: "there" as const, text: windowsAuthorizeKeySteps(await pub.text()).join("\n") }
  const port = config.port ? ["-p", String(config.port)] : []
  return {
    on: "here" as const,
    text: quoteShellArgv(["ssh-copy-id", "-i", `${keyPath}.pub`, ...port, sshTargetOf(config)], { bareSafe: true }),
  }
}

async function explain(
  failure: DiscoverFailure,
  config: MachineConfig,
  deps: ConnectDeps,
  ranOutput: string | undefined,
): Promise<ConnectStep> {
  const target = sshTargetOf(config)
  const reason = discoverReason(failure)
  const failed = { step: "failed" as const, target, reason, ...(ranOutput ? { detail: ranOutput } : {}) }
  if (reason === "auth-denied") {
    const command = await loginCommand(config, failure.windows === true, deps.exec)
    return { ...failed, ...(command ? { command } : {}) }
  }
  if (reason === "host-key-unverified") {
    const port = config.port ? ["-p", String(config.port)] : []
    return { ...failed, command: { on: "here", text: quoteShellArgv(["ssh", ...port, target], { bareSafe: true }) } }
  }
  const fix = installFix(failure, config)
  if (fix) return { ...failed, fix: { id: fix.id, runs: fix.runs } }
  if (reason === "ssh-failed" || reason === "no-daemon" || reason === "bad-status")
    return { ...failed, detail: tail(failure.message) }
  return failed
}

function installFix(failure: DiscoverFailure, config: MachineConfig) {
  if (failure.code !== "NO_ROVE" && failure.code !== "BAD_STATUS") return undefined
  const found = fixesFor(failure, sshTargetOf(config), config).find((one) => one.kind === "install")
  const id = MACHINE_FIXES.find((one) => one === found?.id)
  return found?.kind === "install" && id && found.command
    ? { id, runs: found.display ?? found.command, command: found.command }
    : undefined
}

export async function connectMachine(request: ConnectRequest, deps: ConnectDeps = DEPS): Promise<ConnectStep> {
  const { known } = request.target
  const { loginPath: _relearned, ...stored } = request.target.config
  const config: MachineConfig = { ...stored, strictHostKey: true }
  const target = sshTargetOf(config)

  const key = await deps.checkHostKey(config)
  if (key.state === "unknown") {
    if (!request.trust?.length) return { step: "host-key", target, fingerprints: key.fingerprints }
    const seen = new Set(request.trust)
    if (key.fingerprints.length === 0 || !key.fingerprints.every((line) => seen.has(line)))
      return { step: "failed", target, reason: "host-key-mismatch" }
    key.trust()
  }

  const discover = () => deps.discover(known?.alias ?? target, config, UNSHARED)
  let found = await discover()
  let ran: string | undefined
  if (!found.ok && request.fix) {
    const fix = installFix(found, config)
    if (fix?.id === request.fix) {
      const out = await deps.run(target, config, fix.command, { ...UNSHARED, timeoutMs: FIX_TIMEOUT_MS })
      ran = tail(`${out.stdout}\n${out.stderr}`)
      found = await discover()
    }
  }
  if (!found.ok) return explain(found, config, deps, ran)
  return save(request, config, found)
}

async function save(request: ConnectRequest, config: MachineConfig, found: DiscoverResult): Promise<ConnectStep> {
  const { known } = request.target
  const { status } = found
  const version = status.roveVersion || null
  const identity = { hostname: status.hostname, homeDir: status.homeDir, daemonPid: status.daemonPid }
  const sameNames = identity.hostname === hostname() && identity.homeDir === homeDir()
  if (sameNames && identity.daemonPid === (await request.ownDaemonPid?.()))
    return { step: "failed", target: sshTargetOf(config), reason: "this-machine" }
  const fields = { ...learnedFrom(found), identity, strictHostKey: true as const, checkedAt: new Date().toISOString() }
  if (known) {
    updateMachine(known.alias, fields)
    return { step: "added", alias: known.alias, version }
  }
  const twin = duplicateAliasOf(readMachines(loadStateFile()), "", identity)
  if (twin) return { step: "added", alias: twin, version, already: true }
  const named = defaultMachineAlias({
    typedHost: config.host,
    typedUser: config.user,
    port: config.port,
    remoteHostname: status.hostname,
  })
  const alias = freeMachineAlias(isValidMachineAlias(named) ? named : "machine")
  addMachine(alias, { ...config, ...fields })
  return { step: "added", alias, version }
}
