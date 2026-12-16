import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { type MachineConfig, sshTargetOf } from "@sma1lboy/rove-core/machines/registry.ts"
import { machineIdentityFile } from "@sma1lboy/rove-core/machines/ssh-args.ts"

export interface ReverseTunnelPorts {
  readonly remotePort: number
  readonly localPort: number
}

export function reverseTunnelArgv(config: MachineConfig, ports: ReverseTunnelPorts): string[] {
  const argv = [
    "ssh",
    "-N",
    "-o",
    "BatchMode=yes",
    "-o",
    "ExitOnForwardFailure=yes",
    "-o",
    "ServerAliveInterval=15",
    "-o",
    "ServerAliveCountMax=3",
    "-o",
    "StrictHostKeyChecking=accept-new",
  ]
  if (config.port) argv.push("-p", String(config.port))
  const identity = machineIdentityFile(config)
  if (identity) argv.push("-i", identity)
  argv.push("-R", `127.0.0.1:${ports.remotePort}:127.0.0.1:${ports.localPort}`, sshTargetOf(config))
  return argv
}

const unitName = (alias: string) => `rove-tunnel-${alias}`

export function tunnelServicePath(alias: string, platform: NodeJS.Platform = process.platform): string | null {
  if (platform === "linux") return join(homedir(), ".config", "systemd", "user", `${unitName(alias)}.service`)
  if (platform === "darwin") return join(homedir(), "Library", "LaunchAgents", `run.rove.tunnel.${alias}.plist`)
  return null
}

function absoluteSsh(argv: readonly string[]): string[] {
  const which = spawnSync("sh", ["-c", "command -v ssh"], { encoding: "utf8" })
  const ssh = which.status === 0 ? which.stdout.trim() : "/usr/bin/ssh"
  return [ssh, ...argv.slice(1)]
}

export const shellQuote = (arg: string) => (/^[\w@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replaceAll("'", "'\\''")}'`)
export const xml = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")

export function systemdUnit(alias: string, argv: readonly string[]): string {
  return [
    "[Unit]",
    `Description=Rove reverse tunnel to ${alias}`,
    "After=network-online.target",
    "",
    "[Service]",
    `ExecStart=${argv.map(shellQuote).join(" ")}`,
    "Restart=always",
    "RestartSec=5",
    "",
    "[Install]",
    "WantedBy=default.target",
    "",
  ].join("\n")
}

export function launchdPlist(alias: string, argv: readonly string[]): string {
  const args = argv.map((a) => `    <string>${xml(a)}</string>`).join("\n")
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>run.rove.tunnel.${xml(alias)}</string>
  <key>ProgramArguments</key>
  <array>
${args}
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>5</integer>
</dict>
</plist>
`
}

export interface TunnelInstallResult {
  readonly path: string
  readonly started: boolean
  readonly detail: string
}

export function runServiceCommand(cmd: string, args: readonly string[]): { ok: boolean; out: string } {
  const res = spawnSync(cmd, args, { encoding: "utf8" })
  return { ok: res.status === 0, out: `${res.stdout ?? ""}${res.stderr ?? ""}`.trim() }
}

export function installReverseTunnel(
  alias: string,
  config: MachineConfig,
  ports: ReverseTunnelPorts,
): TunnelInstallResult {
  const path = tunnelServicePath(alias)
  if (!path)
    throw new Error(
      `no supported service manager on ${process.platform}; run \`${reverseTunnelArgv(config, ports).join(" ")}\` yourself`,
    )
  const argv = absoluteSsh(reverseTunnelArgv(config, ports))
  mkdirSync(dirname(path), { recursive: true })
  if (process.platform === "linux") {
    writeFileSync(path, systemdUnit(alias, argv))
    const reload = runServiceCommand("systemctl", ["--user", "daemon-reload"])
    if (!reload.ok) return { path, started: false, detail: `systemd user manager unavailable: ${reload.out}` }
    const start = runServiceCommand("systemctl", ["--user", "enable", "--now", `${unitName(alias)}.service`])
    return { path, started: start.ok, detail: start.out }
  }
  writeFileSync(path, launchdPlist(alias, argv))
  runServiceCommand("launchctl", ["unload", path])
  const load = runServiceCommand("launchctl", ["load", "-w", path])
  return { path, started: load.ok, detail: load.out }
}

export function uninstallReverseTunnel(alias: string): string | null {
  const path = tunnelServicePath(alias)
  if (!path || !existsSync(path)) return null
  if (process.platform === "linux") {
    runServiceCommand("systemctl", ["--user", "disable", "--now", `${unitName(alias)}.service`])
    rmSync(path)
    runServiceCommand("systemctl", ["--user", "daemon-reload"])
  } else {
    runServiceCommand("launchctl", ["unload", "-w", path])
    rmSync(path)
  }
  return path
}
