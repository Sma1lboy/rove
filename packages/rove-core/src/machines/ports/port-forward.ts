import { spawn } from "node:child_process"
import { mkdirSync, rmSync } from "node:fs"
import { type Server, type Socket, createServer } from "node:net"
import { join } from "node:path"
import { type MachineConfig, type MachineEntry, getMachine } from "../registry.ts"
import { type RelayLink, ensureRelayForwards, relayLinkTo } from "../relay/link.ts"
import { PORT_CLOSED, PORT_REFUSED } from "../relay/wire.ts"
import { machineSocketDir, machineSshArgs, machineSshControl, sweepDeadSockets } from "../ssh-args.ts"
import { isWindowsMachine, powershellCommand } from "../windows-remote.ts"
import { NotOnLan, lanIps } from "./lan-lookup.ts"

export type LoopbackAddress = "127.0.0.1" | "::1"
const isLoopback = (address: string): address is LoopbackAddress => address === "127.0.0.1" || address === "::1"
export type PortFailure = "closed" | "denied" | "barred" | "old" | "away"

export interface PortForward {
  readonly path: string
  failure(): PortFailure | null
  drop(): void
}

const MAX_SAID = 4_096
const DENIED_KNOWN_MS = 10 * 60_000
const EXPLAIN_MS = 15_000

export function portFailure(code: number | null, stderr: string): PortFailure {
  if (/administratively prohibited/i.test(stderr)) return "denied"
  if (code === 0 || /open failed|open refused by peer|forwarding failed/i.test(stderr)) return "closed"
  return "away"
}

const sshTo = (alias: string, config: MachineConfig, to: string, mux = true): readonly string[] =>
  machineSshControl(alias, config, ["-W", to], { mux })

export function relayPortFailure(why: string | null): PortFailure {
  if (why === null) return "away"
  if (why === "unknown stream") return "old"
  return why === PORT_CLOSED || why === "" ? "closed" : "barred"
}

interface Carried {
  readonly answered: () => void
  readonly over: (code: number | null, said: string, heard: boolean) => Promise<void>
}

function carry(conn: Socket, [bin = "ssh", ...args]: readonly string[], { answered, over }: Carried): void {
  const child = spawn(bin, args, { stdio: ["pipe", "pipe", "pipe"], windowsHide: true })
  let heard = false
  let said = ""
  let done = false
  const finish = async (code: number | null) => {
    if (done) return
    done = true
    if (!conn.destroyed) await over(code, said, heard)
    conn.end()
  }
  child.stdout.once("data", () => {
    heard = true
    answered()
  })
  child.stderr.on("data", (chunk: Buffer) => {
    if (said.length < MAX_SAID) said += chunk.toString("utf8")
  })
  child.stdin.on("error", () => {})
  conn.on("error", () => {})
  conn.on("close", () => child.kill())
  child.on("error", () => void finish(null))
  child.on("close", (code) => void finish(code))
  conn.pipe(child.stdin)
  child.stdout.pipe(conn, { end: false })
}

async function linkFor(entry: MachineEntry): Promise<RelayLink | null> {
  const open = relayLinkTo(entry.alias)
  if (open) return open
  await ensureRelayForwards(entry.alias, entry).catch(() => false)
  return relayLinkTo(entry.alias)
}

const denied = new Map<string, { readonly answer: Promise<boolean>; readonly until: number }>()

function forwardingDenied(alias: string, config: MachineConfig, to: string): Promise<boolean> {
  const known = denied.get(alias)
  if (known && Date.now() < known.until) return known.answer
  const answer = new Promise<boolean>((resolve) => {
    const [bin = "ssh", ...args] = sshTo(alias, config, to, false)
    const child = spawn(bin, args, { stdio: ["pipe", "ignore", "pipe"], windowsHide: true, timeout: EXPLAIN_MS })
    let said = ""
    child.stdin.on("error", () => {})
    child.stderr.on("data", (chunk: Buffer) => {
      said += chunk.toString("utf8")
    })
    child.on("error", () => resolve(false))
    child.on("close", (code) => resolve(portFailure(code, said) === "denied"))
  })
  denied.set(alias, { answer, until: Date.now() + DENIED_KNOWN_MS })
  return answer
}

interface Held extends PortForward {
  readonly server: Server
}

const LOOKUP_MS = 10_000

async function ipThere(alias: string, config: MachineConfig, host: string): Promise<string> {
  const ask = (name: string) =>
    new Promise<string[]>((resolve, reject) => {
      const command = isWindowsMachine(config)
        ? powershellCommand(`[Net.Dns]::GetHostAddresses('${name}') | % IPAddressToString`)
        : `getent ahostsv4 ${name} 2>/dev/null || dscacheutil -q host -a name ${name}`
      const [bin = "ssh", ...args] = [...machineSshArgs(alias, config), command]
      const child = spawn(bin, args, { stdio: ["ignore", "pipe", "ignore"], windowsHide: true, timeout: LOOKUP_MS })
      let said = ""
      child.stdout.on("data", (chunk: Buffer) => {
        said += chunk.toString("utf8")
      })
      child.on("error", reject)
      child.on("close", (code) =>
        code === null || code === 255
          ? reject(new Error(`${alias} did not answer`))
          : resolve(said.match(/\b\d{1,3}(\.\d{1,3}){3}\b/g) ?? []),
      )
    })
  const [ip = ""] = await lanIps(host, ask, "", alias)
  return ip
}

const held = new Map<string, Promise<Held>>()
let made = 0

let exitHooked = false
const paths = new Set<string>()
function removeOwnSocketsOnExit(): void {
  if (exitHooked) return
  exitHooked = true
  process.once("exit", () => {
    for (const path of paths) rmSync(path, { force: true })
  })
}

async function listen(alias: string, port: number, address: string, onDrop: () => void, home?: string): Promise<Held> {
  const dir = machineSocketDir(alias, home)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  sweepDeadSockets(dir)
  removeOwnSocketsOnExit()
  const path = join(dir, `f.${(made++).toString(36)}.${process.pid.toString(36)}.sock`)
  const conns = new Set<Socket>()
  let failure: PortFailure | null = null
  const server = createServer({ pauseOnConnect: true }, async (conn) => {
    const config = getMachine(alias)
    if (!config) return void conn.destroy()
    conns.add(conn)
    conn.on("close", () => conns.delete(conn))
    if (config.relay) {
      let heard = false
      const over = (why: string | null) => {
        if (heard && why === "") return
        failure = why === PORT_REFUSED && !isLoopback(address) ? "old" : relayPortFailure(why)
        if (heard) onDrop()
      }
      conn.on("error", () => {})
      const link = await linkFor({ ...config, alias })
      if (!link) {
        over(null)
        return void conn.destroy()
      }
      return void link.attach("port", conn, { port, address }, over, () => {
        heard = true
        failure = null
      })
    }
    let to = address === "::1" ? `[::1]:${port}` : `${address}:${port}`
    if (!isLoopback(address)) {
      try {
        to = `${await ipThere(alias, config, address)}:${port}`
      } catch (err) {
        failure = err instanceof NotOnLan ? "closed" : "away"
        return void conn.destroy()
      }
    }
    carry(conn, sshTo(alias, config, to), {
      answered: () => {
        failure = null
      },
      over: async (code, said, heard) => {
        if (heard && code === 0) return
        const why = portFailure(code, said)
        const hidden = why === "closed" && /refused by peer/i.test(said)
        failure = hidden && (await forwardingDenied(alias, config, to)) ? "denied" : why
        if (heard) onDrop()
      },
    })
  })
  server.unref()
  rmSync(path, { force: true })
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject)
    server.listen(path, resolve)
  })
  paths.add(path)
  return {
    server,
    path,
    failure: () => failure,
    drop: () => {
      for (const conn of conns) conn.destroy()
    },
  }
}

export function forwardPort(
  alias: string,
  port: number,
  address: string,
  onDrop: () => void,
  home?: string,
): Promise<PortForward> {
  const key = `${home ?? ""}\n${alias}\n${port}\n${address}`
  const known = held.get(key)
  if (known) return known
  const opened = listen(alias, port, address, onDrop, home)
  held.set(key, opened)
  opened.catch(() => held.delete(key))
  return opened
}
