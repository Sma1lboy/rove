import { createHash } from "node:crypto"
import { existsSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { isProcessAlive, shortHomeTag } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import { homeDir } from "../env.ts"
import type { MachineConfig } from "./registry.ts"
import { refuseSshOnRelay, sshTargetOf } from "./registry.ts"
import { isWindowsMachine } from "./windows-remote.ts"

const CONTROL_PERSIST_SECONDS = 300

export function machineSocketDir(alias: string, home = homeDir()): string {
  const natural = join(home, ".rove", "machines", alias)
  if (
    Buffer.byteLength(join(natural, `cm.${"x".repeat(ADDRESS_TAG_CHARS)}.${"x".repeat(16)}`), "utf8") <=
    SOCKET_PATH_LIMIT
  )
    return natural
  return join(tmpdir(), `rove-m-${shortHomeTag(home)}-${shortHomeTag(alias)}`)
}

const SOCKET_PATH_LIMIT = 100
const ADDRESS_TAG_CHARS = 8

function addressTag({ host, user, port }: Pick<MachineConfig, "host" | "user" | "port">): string {
  return createHash("sha256")
    .update(JSON.stringify([host, user, port]))
    .digest("hex")
    .slice(0, ADDRESS_TAG_CHARS)
}

export function useStdioTransport(
  platform: NodeJS.Platform = process.platform,
  machine: Pick<MachineConfig, "sockets" | "roveBin" | "sandbox"> = {},
): boolean {
  return (
    platform === "win32" ||
    process.env.ROVE_MACHINE_TRANSPORT === "stdio" ||
    isWindowsMachine(machine) ||
    machine.sandbox !== undefined
  )
}

type Transport = Pick<MachineConfig, "host" | "user" | "port" | "relay" | "sockets" | "roveBin" | "sandbox">

function socketName(kind: "daemon" | "pty", config: Transport): string {
  const own = `${process.pid.toString(36)}.sock`
  if (config.relay) return `${kind[0]}.${config.relay.id.slice(0, 8)}.${own}`
  return useStdioTransport(undefined, config) ? `${kind[0]}.${own}` : `${kind}.${addressTag(config)}.sock`
}

export function localDaemonSocketPath(alias: string, home: string | undefined, config: Transport): string {
  return join(machineSocketDir(alias, home), socketName("daemon", config))
}

export function localPtySocketPath(alias: string, home: string | undefined, config: Transport): string {
  return join(machineSocketDir(alias, home), socketName("pty", config))
}

export function sweepDeadSockets(dir: string): void {
  for (const name of readdirSync(dir)) {
    const pid = Number.parseInt(/^[dpf]\.(?:[^.]+\.)?([0-9a-z]+)\.sock$/.exec(name)?.[1] ?? "", 36)
    if (pid && !isProcessAlive(pid)) rmSync(join(dir, name), { force: true })
  }
}

function controlPath(alias: string, config: MachineConfig, home?: string): string {
  return join(machineSocketDir(alias, home), `cm.${addressTag(config)}`)
}

export function sandboxExecShim(alias: string, home = homeDir()): string {
  return join(home, ".rove", "machines", alias, "exec")
}

export function hubKeyPath(home = homeDir()): string {
  return join(home, ".rove", "ssh", "hub_ed25519")
}

export function machineIdentityFile(config: MachineConfig, home = homeDir()): string | undefined {
  if (config.auth.kind !== "key") return undefined
  if (config.auth.keyPath) return config.auth.keyPath
  const hubKey = hubKeyPath(home)
  return existsSync(hubKey) ? hubKey : undefined
}

export const SSH_LIVENESS = [
  "-o",
  "ConnectTimeout=10",
  "-o",
  "ServerAliveInterval=15",
  "-o",
  "ServerAliveCountMax=3",
] as const

interface SshArgOptions {
  readonly home?: string
  readonly batch?: boolean
  readonly mux?: boolean
  readonly wake?: boolean
}

export const NO_WAKE = "--no-wake"

export function machineSshArgs(alias: string, config: MachineConfig, opts: SshArgOptions = {}): string[] {
  refuseSshOnRelay(config)
  if (config.sandbox) {
    return [sandboxExecShim(alias, opts.home), ...(opts.wake === false ? [NO_WAKE] : []), config.sandbox.id]
  }
  return [...sshFlags(alias, config, opts), "--", sshTargetOf(config)]
}

export function machineSshControl(
  alias: string,
  config: MachineConfig,
  args: readonly string[],
  opts: SshArgOptions = {},
): string[] {
  return [...sshFlags(alias, config, opts), ...args, "--", sshTargetOf(config)]
}

function sshFlags(alias: string, config: MachineConfig, opts: SshArgOptions): string[] {
  const argv = ["ssh"]
  if (opts.batch !== false) argv.push("-o", "BatchMode=yes")
  if (opts.mux !== false && process.platform !== "win32") {
    argv.push(
      "-o",
      "ControlMaster=auto",
      "-o",
      `ControlPath=${controlPath(alias, config, opts.home)}`,
      "-o",
      `ControlPersist=${CONTROL_PERSIST_SECONDS}`,
    )
  }
  argv.push(...SSH_LIVENESS, "-o", `StrictHostKeyChecking=${config.strictHostKey ? "yes" : "accept-new"}`)
  if (config.port) argv.push("-p", String(config.port))
  const identity = machineIdentityFile(config, opts.home)
  if (identity) argv.push("-i", identity)
  return argv
}
