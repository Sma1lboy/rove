import { type ChildProcess, spawn } from "node:child_process"
import { mkdirSync, rmSync } from "node:fs"
import { type Server, type Socket, createServer } from "node:net"
import { shQuote } from "@sma1lboy/rove-core/exec/exec-host.ts"
import type { MachineConfig } from "@sma1lboy/rove-core/machines/registry.ts"
import {
  localDaemonSocketPath,
  localPtySocketPath,
  machineSocketDir,
  machineSshArgs,
} from "@sma1lboy/rove-core/machines/ssh-args.ts"
import { isWindowsMachine } from "@sma1lboy/rove-core/machines/windows-remote.ts"
import { logClientError } from "@sma1lboy/rove-daemon/client/client-log.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { remoteRove } from "./discover.ts"
import { PreambleStripper, RELAY_PREAMBLE } from "./relay-preamble.ts"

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

export function relayCommand(
  machine: Pick<MachineConfig, "roveBin" | "loginPath" | "relayPreamble" | "sandbox" | "sockets">,
  pty: boolean,
): string {
  const flags = [...(pty ? ["--pty"] : []), ...(machine.relayPreamble ? ["--preamble"] : [])]
  const rove = remoteRove(machine, ["daemon", "relay", ...flags])
  const sock = machine.sockets?.[pty ? "pty" : "daemon"]
  if (!machine.sandbox || !sock) return rove
  const to = `UNIX-CONNECT:${shQuote(sock)}`
  const ready = machine.relayPreamble
    ? `printf '${RELAY_PREAMBLE.replaceAll("\0", "\\000").replace("\n", "\\n")}'; `
    : ""
  return `if command -v socat >/dev/null 2>&1 && socat -u OPEN:/dev/null ${to} 2>/dev/null; then ${ready}exec socat - ${to}; else ${rove}; fi`
}

const servers = new Map<string, Server>()

function letProcessExitWhileRelaying(conn: Socket, child: ChildProcess): void {
  for (const handle of [conn, child, child.stdin, child.stdout]) (handle as Partial<Socket> | null)?.unref?.()
}

function serve(path: string, argv: readonly string[], preamble: boolean): Promise<void> {
  if (servers.has(path)) return Promise.resolve()
  const server = createServer((conn) => {
    const [cmd, ...args] = argv
    const child: ChildProcess = spawn(cmd ?? "ssh", args, { stdio: ["pipe", "pipe", "ignore"], windowsHide: true })
    letProcessExitWhileRelaying(conn, child)
    conn.pipe(child.stdin as NodeJS.WritableStream)
    const end = () => {
      conn.destroy()
      child.kill()
    }
    if (preamble) {
      const stripper = new PreambleStripper()
      child.stdout?.on("data", (chunk: Buffer) => {
        const out = stripper.push(chunk)
        if (out === null) end()
        else if (out.length > 0) conn.write(out)
      })
    } else {
      child.stdout?.pipe(conn)
    }
    conn.on("close", () => child.kill())
    conn.on("error", end)
    child.on("exit", () => conn.end())
    child.on("error", (err) => {
      logClientError("machines", err)
      end()
    })
  })
  servers.set(path, server)
  return new Promise((resolve, reject) => {
    server.once("error", (err) => {
      servers.delete(path)
      reject(err)
    })
    rmSync(path, { force: true })
    server.unref()
    server.listen(path, () => resolve())
  })
}

export function relayAnswers(alias: string, home?: string, signal?: AbortSignal): Promise<boolean> {
  return daemonAnswers(localDaemonSocketPath(alias, home), signal)
}

export async function daemonAnswers(path: string, signal?: AbortSignal): Promise<boolean> {
  if (signal?.aborted) return false
  const client = new RoveDaemonClient(path)
  signal?.addEventListener("abort", () => client.close(), { once: true })
  try {
    await client.request("hello", { tasks: false })
    return true
  } catch {
    return false
  } finally {
    client.close()
  }
}

export async function ensureStdioForwards(args: {
  readonly alias: string
  readonly config: MachineConfig
  readonly home?: string
}): Promise<void> {
  mkdirSync(machineSocketDir(args.alias, args.home), { recursive: true })
  const ssh = machineSshArgs(args.alias, args.config, { home: args.home })
  const preamble = args.config.relayPreamble === true
  await serve(localDaemonSocketPath(args.alias, args.home), [...ssh, relayCommand(args.config, false)], preamble)
  await serve(localPtySocketPath(args.alias, args.home), [...ssh, relayCommand(args.config, true)], preamble)
}

export function stopStdioForwards(alias: string, home?: string): void {
  for (const path of [localDaemonSocketPath(alias, home), localPtySocketPath(alias, home)]) {
    servers.get(path)?.close()
    servers.delete(path)
  }
}
