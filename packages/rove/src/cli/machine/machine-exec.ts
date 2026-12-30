import { type ChildProcess, spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import {
  type RemoteProcess,
  announcedCommand,
  announcedProcess,
  stopTreeCommand,
} from "@sma1lboy/rove-core/exec/remote-stop.ts"
import { quoteShellArg } from "@sma1lboy/rove-core/lib/pure/shell-command.ts"
import { runOnMachine } from "@sma1lboy/rove-core/machines/discover.ts"
import { machinePtySocket } from "@sma1lboy/rove-core/machines/forward.ts"
import { type MachineEntry, getMachine, isRelayMachine } from "@sma1lboy/rove-core/machines/registry.ts"
import { type ExecControl, RelayLink } from "@sma1lboy/rove-core/machines/relay/link.ts"
import { readLink } from "@sma1lboy/rove-core/machines/relay/store.ts"
import { machineSshArgs } from "@sma1lboy/rove-core/machines/ssh-args.ts"
import { isWindowsMachine } from "@sma1lboy/rove-core/machines/windows-remote.ts"
import { ownConnectionArgv } from "@sma1lboy/rove-core/machines/windows/own-connection.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"

const CLI = `${ROVE_PRODUCT_NAME} machine exec`
const OWN_FAILURE = 255
const TIMED_OUT = 124
const STOP_THERE_MS = 15_000

export const EXEC_USAGE = [
  "  exec [-t] [--cwd <dir>] [--timeout <seconds>] <alias> <command>",
  "                          Run a shell command on <alias> as its user and pass stdin, stdout, stderr and the",
  "                          exit code through (255: the command never ran or the link dropped; 124: timed out).",
  "                          --cwd is a directory there (default: its home); -t gives the command a terminal",
]

const EXEC_SYNOPSIS = `${CLI} [-t] [--cwd <dir>] [--timeout <seconds>] <alias> <command>`

export const EXEC_HELP = `usage: ${EXEC_SYNOPSIS}

Run a shell command on <alias> as its user. stdin, stdout, stderr and the exit code pass through.

  -t                   give the command a terminal (not with --timeout)
  --cwd <dir>          a directory on that machine (default: its home)
  --timeout <seconds>  end the command after this long; exit code 124
  -h, --help           show this help

Options go before <alias>; everything after it is the command, so its own flags reach it.
Exit code 255: the command never ran, or the link dropped and the result is unknown.

examples:
  ${CLI} gpu 'git status --short'
  ${CLI} --cwd /home/me/app --timeout 600 gpu 'bun test'
  ${CLI} gpu 'cat > notes.txt' < notes.txt
  ${CLI} gpu ls --help
  ${CLI} -t gpu htop
`

interface ExecArgs {
  readonly tty: boolean
  readonly cwd?: string
  readonly timeoutMs?: number
  readonly pairing?: string
  readonly alias: string
  readonly cmd: string
}

function note(line: string): void {
  process.stderr.write(`${CLI}: ${line}\n`)
}

export function parseExecArgs(argv: readonly string[]): ExecArgs | string | { readonly help: true } {
  const rest = [...argv]
  let tty = false
  let cwd: string | undefined
  let timeoutMs: number | undefined
  let pairing: string | undefined
  while (rest[0]?.startsWith("-")) {
    const flag = rest.shift() as string
    if (flag === "--") break
    const eq = flag.indexOf("=")
    const name = eq === -1 ? flag : flag.slice(0, eq)
    const value = (): string | undefined => (eq === -1 ? rest.shift() : flag.slice(eq + 1))
    if (flag === "-h" || flag === "--help") return { help: true }
    if (name === "-t") tty = true
    else if (name === "--cwd") {
      cwd = value()
      if (!cwd) return "--cwd needs a directory on that machine"
    } else if (name === "--timeout") {
      const seconds = Number(value())
      if (!(seconds > 0) || seconds > 86_400) return "--timeout needs a number of seconds (up to 86400)"
      timeoutMs = Math.round(seconds * 1000)
    } else if (name === "--pairing") pairing = value()
    else return `unknown flag "${flag}"`
  }
  const [alias, ...words] = rest
  if (words[0] === "--") words.shift()
  const cmd = words.join(" ")
  if (!alias || cmd.trim() === "") return "needs a machine alias and a command"
  if (tty && timeoutMs !== undefined) return "-t and --timeout do not combine"
  return {
    tty,
    alias,
    cmd,
    ...(cwd ? { cwd } : {}),
    ...(timeoutMs ? { timeoutMs } : {}),
    ...(pairing ? { pairing } : {}),
  }
}

export async function machineExec(argv: readonly string[]): Promise<number> {
  const args = parseExecArgs(argv)
  if (typeof args === "string") {
    note(`${args}\nusage: ${EXEC_SYNOPSIS}`)
    return OWN_FAILURE
  }
  if ("help" in args) {
    process.stdout.write(EXEC_HELP)
    return 0
  }
  const config = getMachine(args.alias)
  if (!config) {
    note(`no machine named "${args.alias}" (see \`${ROVE_PRODUCT_NAME} machine list\`)`)
    return OWN_FAILURE
  }
  const entry: MachineEntry = { alias: args.alias, ...config }
  if (args.pairing && entry.relay?.id !== args.pairing) {
    note(
      `"${args.alias}" no longer names the computer this workspace was made on (it was removed or paired again), so nothing ran. Start a new session for the computer it names now`,
    )
    return OWN_FAILURE
  }
  try {
    if (!isRelayMachine(entry)) return await overSsh(entry, args)
    return await (args.tty ? relayTty(entry, args) : relayPiped(entry, args))
  } catch (err) {
    note(`${args.alias}: ${err instanceof Error ? err.message : String(err)}`)
    return OWN_FAILURE
  } finally {
    await Promise.all([process.stdout, process.stderr].map(drained))
  }
}

function drained(stream: NodeJS.WriteStream): Promise<void> {
  return new Promise((done) => {
    const check = (): void => void (stream.writableLength > 0 ? setTimeout(check, 10) : done())
    stream.write("", check)
  })
}

function onSignals(stop: (code: number) => void): void {
  for (const [signal, code] of [
    ["SIGINT", 130],
    ["SIGTERM", 143],
    ["SIGHUP", 129],
  ] as const) {
    process.once(signal, () => stop(code))
  }
}

function overSsh(entry: MachineEntry, args: ExecArgs): Promise<number> {
  const windows = isWindowsMachine(entry)
  const ssh = machineSshArgs(entry.alias, entry, { mux: !windows })
  const [bin = "ssh", ...rest] = ssh
  const remote = args.cwd ? `cd ${quoteShellArg(args.cwd)} && ${args.cmd}` : args.cmd
  if (args.tty) return sshEnds(entry, spawn(bin, ["-t", ...rest, remote], { stdio: "inherit" }))
  const mark = randomUUID()
  const [run = bin, ...argv] =
    windows && process.platform !== "win32"
      ? ownConnectionArgv(ssh, remote)
      : [...ssh, windows ? remote : announcedCommand(remote, mark)]
  const child = spawn(run, argv, { stdio: ["inherit", "inherit", "pipe"] })
  let there: RemoteProcess | undefined
  const read = announcedProcess(
    mark,
    (found) => {
      there = found
    },
    (chunk) => void process.stderr.write(chunk),
  )
  child.stderr.on("data", read)
  child.stderr.on("end", () => read())
  const stopThere = async (): Promise<void> => {
    const stopped =
      there && (await runOnMachine(entry.alias, entry, stopTreeCommand(there), { timeoutMs: STOP_THERE_MS }))
    if (!stopped || stopped.exitCode !== 0) note(`${entry.alias}: the command may still be running there`)
  }
  return sshEnds(entry, child, stopThere, args.timeoutMs)
}

function sshEnds(
  entry: MachineEntry,
  child: ChildProcess,
  stopThere?: () => Promise<void>,
  timeoutMs?: number,
): Promise<number> {
  return new Promise((resolve) => {
    let forced: number | undefined
    let stopping: Promise<void> | undefined
    const stop = (code: number): void => {
      if (stopping) return
      forced = code
      stopping = (stopThere?.() ?? Promise.resolve()).then(() => void child.kill("SIGTERM"))
    }
    const timer = timeoutMs ? setTimeout(() => stop(TIMED_OUT), timeoutMs) : undefined
    onSignals(stop)
    child.on("error", (err) => {
      note(`${entry.alias}: ${err.message}`)
      resolve(OWN_FAILURE)
    })
    child.on("close", async (code) => {
      clearTimeout(timer)
      await stopping
      resolve(forced ?? code ?? OWN_FAILURE)
    })
  })
}

function relayPiped(entry: MachineEntry, args: ExecArgs): Promise<number> {
  const creds = readLink(entry.relay?.id ?? "")
  if (!creds) throw new Error("this computer lost the pairing's key: remove the machine and pair again")
  const link = new RelayLink(creds.server, creds.secret)
  return new Promise((resolve) => {
    let finished = false
    let control: ExecControl | undefined
    const finish = (code: number, why?: string): void => {
      if (finished) return
      finished = true
      if (why) {
        note(
          why === "unknown stream"
            ? `${entry.alias}: Rove on ${entry.relay?.hostName} is too old to run commands through the relay; run \`${ROVE_PRODUCT_NAME} update\` there`
            : `${entry.alias}: ${why}`,
        )
      }
      process.stdin.destroy()
      link.close()
      resolve(code)
    }
    onSignals((code) => {
      control?.kill()
      setTimeout(() => finish(code), 200)
    })
    void link
      .exec(
        {
          cmd: args.cmd,
          ...(args.cwd ? { cwd: args.cwd } : {}),
          ...(args.timeoutMs ? { timeoutMs: args.timeoutMs } : {}),
        },
        { data: (chunk, stderr) => void (stderr ? process.stderr : process.stdout).write(chunk), exit: finish },
      )
      .then((running) => {
        if (finished) return
        control = running
        process.stdin.on("data", (chunk: Buffer) => {
          running.write(chunk)
          if (!running.congested()) return
          process.stdin.pause()
          const wait = setInterval(() => {
            if (!finished && running.congested()) return
            clearInterval(wait)
            if (!finished) process.stdin.resume()
          }, 50)
        })
        process.stdin.on("end", () => running.end())
        process.stdin.on("error", () => running.end())
      })
  })
}

async function relayTty(entry: MachineEntry, args: ExecArgs): Promise<number> {
  const client = new RoveDaemonClient(await machinePtySocket(entry.alias))
  const key = `machine-exec::${randomUUID()}`
  const raw = process.stdin.isTTY === true
  let settled = false
  try {
    return await new Promise<number>((resolve, reject) => {
      client.on("pty.data", (frame) => {
        const payload = frame.payload as { key?: string; data?: string }
        if (payload.key === key && payload.data) process.stdout.write(Buffer.from(payload.data, "base64"))
      })
      client.onLifecycle("close", () => {
        if (settled) return
        note(`${entry.alias}: the link dropped; the terminal there is ended`)
        resolve(OWN_FAILURE)
      })
      client.on("pty.exit", (frame) => {
        const payload = frame.payload as { key?: string; code?: number | null }
        if (payload.key === key) resolve(payload.code ?? OWN_FAILURE)
      })
      const size = (): { cols: number; rows: number } => ({
        cols: process.stdout.columns || 80,
        rows: process.stdout.rows || 24,
      })
      client
        .request("pty.open", {
          key,
          cwd: args.cwd ?? "/",
          command: ["/bin/sh", "-c", args.cwd ? args.cmd : `cd "$HOME" && ${args.cmd}`],
          ...size(),
        })
        .then(() => {
          if (raw) process.stdin.setRawMode(true)
          process.stdin.on("data", (chunk: Buffer) => {
            client.request("pty.write", { key, data: chunk.toString("utf8") }).catch(reject)
          })
          process.stdout.on("resize", () => void client.request("pty.resize", { key, ...size() }).catch(() => {}))
          onSignals(resolve)
        }, reject)
    })
  } finally {
    settled = true
    if (raw) process.stdin.setRawMode(false)
    process.stdin.destroy()
    await client.request("pty.kill", { key }).catch(() => {})
    client.close()
  }
}
