import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { type MachineMcp, getMachine, isRelayMachine } from "@sma1lboy/rove-core/machines/registry.ts"
import { machineSshArgs } from "@sma1lboy/rove-core/machines/ssh-args.ts"

export interface ForwardedMcp {
  readonly server: string
  readonly url: string
  readonly target: { readonly host: string; readonly port: number }
  readonly port: number
}

export function forwardedServerName(name: string, machine: string): string {
  return `${name}-${machine}`.replace(/[^A-Za-z0-9_-]/g, "_")
}

export function forwardPort(machine: string, host: string, port: number): number {
  const digest = createHash("sha256").update(`${machine}\0${host}:${port}`).digest()
  return 20_000 + (digest.readUInt32BE(0) % 40_000)
}

export function forwardedMcp(machine: string, servers: readonly MachineMcp[]): ForwardedMcp[] {
  return servers.flatMap((entry) => {
    let url: URL
    try {
      url = new URL(entry.url)
    } catch {
      return []
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") return []
    const port = Number(url.port) || (url.protocol === "https:" ? 443 : 80)
    const host = url.hostname
    const local = forwardPort(machine, host, port)
    const here = new URL(url)
    here.hostname = "127.0.0.1"
    here.port = String(local)
    return [
      { server: forwardedServerName(entry.name, machine), url: here.toString(), target: { host, port }, port: local },
    ]
  })
}

export function machineMcp(machine: string): ForwardedMcp[] {
  const config = getMachine(machine)
  return config && !isRelayMachine(config) ? forwardedMcp(machine, config.mcp ?? []) : []
}

export function ensureMcpForwards(machine: string, forwards: readonly ForwardedMcp[]): ForwardedMcp[] {
  const config = getMachine(machine)
  if (!config || forwards.length === 0) return config ? [] : [...forwards]
  const base = machineSshArgs(machine, config)
  const flags = base.slice(1, -1)
  const target = base.at(-1) ?? machine
  const ssh = (args: readonly string[], timeout: number) =>
    spawnSync(base[0] ?? "ssh", [...flags, ...args, target], { stdio: "ignore", timeout }).status === 0
  const master =
    ssh(["-O", "check"], 5_000) ||
    spawnSync(base[0] ?? "ssh", [...base.slice(1), "exit"], { stdio: "ignore", timeout: 30_000 }).status === 0
  if (!master) return [...forwards]
  return forwards.filter(
    (fwd) => !ssh(["-O", "forward", "-L", `127.0.0.1:${fwd.port}:${fwd.target.host}:${fwd.target.port}`], 10_000),
  )
}
