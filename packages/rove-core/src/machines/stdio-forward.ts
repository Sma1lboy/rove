import { type ChildProcess, spawn } from "node:child_process"
import { existsSync, mkdirSync, rmSync } from "node:fs"
import { type Server, type Socket, createServer } from "node:net"
import { shQuote } from "@sma1lboy/rove-core/exec/exec-host.ts"
import type { MachineConfig } from "@sma1lboy/rove-core/machines/registry.ts"
import {
  localDaemonSocketPath,
  localPtySocketPath,
  machineSocketDir,
  machineSshArgs,
  sweepDeadSockets,
} from "@sma1lboy/rove-core/machines/ssh-args.ts"
import { logClientError } from "@sma1lboy/rove-daemon/client/client-log.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { remoteRove } from "./discover.ts"
import { PreambleStripper, RELAY_PREAMBLE } from "./relay-preamble.ts"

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

interface Served {
  readonly server: Server
  argv: readonly string[]
  preamble: boolean
}

const servers = new Map<string, Served>()

let exitHooked = false
function removeOwnSocketsOnExit(): void {
  if (exitHooked) return
  exitHooked = true
  process.once("exit", () => {
    for (const path of servers.keys()) rmSync(path, { force: true })
  })
}

function letProcessExitWhileRelaying(conn: Socket, child: ChildProcess): void {
  for (const handle of [conn, child, child.stdin, child.stdout]) (handle as Partial<Socket> | null)?.unref?.()
}

function serve(path: string, argv: readonly string[], preamble: boolean): Promise<void> {
  const held = servers.get(path)
  if (held && existsSync(path)) {
    Object.assign(held, { argv, preamble })
    return Promise.resolve()
  }
  held?.server.close()
  removeOwnSocketsOnExit()
  const server = createServer((conn) => {
    const { argv, preamble } = served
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
  const served: Served = { server, argv, preamble }
  servers.set(path, served)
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

const PROBE_HOLDS_MS = 2_000
const probes = new Map<string, { readonly answer: Promise<boolean>; until: number }>()

export function daemonAnswersLately(
  path: string,
  signal?: AbortSignal,
  ask: (path: string) => Promise<boolean> = daemonAnswers,
  now: () => number = Date.now,
): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false)
  let probe = probes.get(path)
  if (!probe || now() >= probe.until) {
    const mine = { answer: ask(path), until: now() + PROBE_HOLDS_MS }
    void mine.answer.then((yes) => {
      if (!yes) mine.until = 0
    })
    probes.set(path, mine)
    probe = mine
  }
  if (!signal) return probe.answer
  const { answer } = probe
  return new Promise((resolve) => {
    const stop = () => resolve(false)
    signal.addEventListener("abort", stop, { once: true })
    void answer.then((yes) => {
      signal.removeEventListener("abort", stop)
      resolve(yes)
    })
  })
}

export async function ensureStdioForwards(args: {
  readonly alias: string
  readonly config: MachineConfig
  readonly home?: string
}): Promise<string> {
  const dir = machineSocketDir(args.alias, args.home)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  sweepDeadSockets(dir)
  const ssh = machineSshArgs(args.alias, args.config, { home: args.home })
  const preamble = args.config.relayPreamble === true
  const daemonPath = localDaemonSocketPath(args.alias, args.home, args.config)
  await serve(daemonPath, [...ssh, relayCommand(args.config, false)], preamble)
  await serve(
    localPtySocketPath(args.alias, args.home, args.config),
    [...ssh, relayCommand(args.config, true)],
    preamble,
  )
  return daemonPath
}

export function stopStdioForwards(alias: string, config: MachineConfig, home?: string): void {
  for (const path of [localDaemonSocketPath(alias, home, config), localPtySocketPath(alias, home, config)]) {
    servers.get(path)?.server.close()
    rmSync(path, { force: true })
    servers.delete(path)
    probes.delete(path)
  }
}
