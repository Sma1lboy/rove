import { spawn, spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { mkdir, open, readFile as readFileAsync, readdir as readdirAsync } from "node:fs/promises"
import { setImmediate } from "node:timers"
import { quoteShellArg, quoteShellArgv } from "../lib/pure/shell-command"
import { SSH_LIVENESS } from "../machines/ssh-args.ts"
import { HEARTBEAT_MS, stoppableCommand } from "./remote-stop.ts"

export type RemoteAuth =
  | { readonly kind: "key"; readonly keyPath?: string }
  | { readonly kind: "password"; readonly getPassword: () => string | null }

export interface RemoteSpec {
  readonly host: string
  readonly user: string
  readonly port?: number
  readonly auth: RemoteAuth
  readonly controlPath: string
}

export interface ExecResult {
  readonly stdout: string
  readonly stderr: string
  readonly exitCode: number
}

export interface ExecOpts {
  readonly cwd?: string
  readonly env?: Readonly<Record<string, string>>
  readonly signal?: AbortSignal
  readonly onStderr?: (chunk: string) => void
  readonly onStdout?: (chunk: string) => void | Promise<void>
  readonly tellLost?: boolean
}

export interface ExecHost {
  readonly isRemote: boolean
  run(argv: readonly string[], opts?: ExecOpts): Promise<ExecResult>
  exists(path: string): Promise<boolean>
  mkdirp(path: string): Promise<void>
  readFile(path: string, maxBytes?: number): Promise<string | null>
  readdir(path: string): Promise<string[]>
  wrapCommand(command: string, opts?: { readonly tty?: boolean; readonly cwd?: string }): string
  ensureReady(): void
}

export const shQuote = quoteShellArg

export const shJoin = quoteShellArgv

function shToken(s: string): string {
  return /^[A-Za-z0-9_@%+=:,./-]+$/.test(s) ? s : quoteShellArg(s)
}

export function remoteShellCommand(command: string, cwd?: string): string {
  return cwd ? `cd ${shQuote(cwd)} && ${command}` : command
}

function remoteEnvPrefix(env: Readonly<Record<string, string>> | undefined): string {
  if (!env) return ""
  const pairs = Object.entries(env).filter(([key]) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(key))
  if (pairs.length === 0) return ""
  return `${pairs.map(([key, value]) => `${key}=${shQuote(value)}`).join(" ")} `
}

export function remoteCommandText(argv: readonly string[], opts: Pick<ExecOpts, "cwd" | "env"> = {}): string {
  return remoteShellCommand(`${remoteEnvPrefix(opts.env)}${shJoin(argv)}`, opts.cwd)
}

export function sshConnectArgs(spec: RemoteSpec, opts: { tty?: boolean; batch?: boolean } = {}): string[] {
  const argv = ["ssh"]
  if (opts.tty) argv.push("-tt")
  if (opts.batch) argv.push("-o", "BatchMode=yes")
  argv.push("-o", "ControlMaster=auto", "-o", `ControlPath=${spec.controlPath}`, "-o", "ControlPersist=300")
  argv.push(...SSH_LIVENESS, "-o", "StrictHostKeyChecking=accept-new")
  if (spec.port) argv.push("-p", String(spec.port))
  if (spec.auth.kind === "key" && spec.auth.keyPath) argv.push("-i", spec.auth.keyPath)
  argv.push(`${spec.user}@${spec.host}`)
  return argv
}

const waitingToStart: (() => void)[] = []
let startedOne = false

function startInTurn(start: () => void): void {
  if (startedOne) {
    waitingToStart.push(start)
    return
  }
  startedOne = true
  setImmediate(() => {
    startedOne = false
    const next = waitingToStart.shift()
    if (next) startInTurn(next)
  })
  start()
}

function spawnCollect(
  argv: readonly string[],
  opts: Pick<ExecOpts, "cwd" | "signal" | "onStderr" | "onStdout"> & {
    env?: NodeJS.ProcessEnv
    heartbeat?: boolean
  } = {},
): Promise<ExecResult> {
  return new Promise((resolve) =>
    startInTurn(() => {
      const [cmd, ...rest] = argv
      let stdout = ""
      let stderr = ""
      let settled = false
      let beat: ReturnType<typeof setInterval> | undefined
      const finish = (exitCode: number) => {
        if (settled) return
        settled = true
        clearInterval(beat)
        resolve({ stdout, stderr, exitCode })
      }
      let child: ReturnType<typeof spawn>
      try {
        child = spawn(cmd ?? "", rest, {
          cwd: opts.cwd,
          env: opts.env,
          shell: false,
          signal: opts.signal,
        })
      } catch {
        finish(-1)
        return
      }
      child.stdout?.setEncoding("utf8")
      child.stdout?.on("data", (d: string) => {
        if (!opts.onStdout) {
          stdout += d
          return
        }
        const taken = opts.onStdout(d)
        if (!(taken instanceof Promise)) return
        const resume = () => child.stdout?.resume()
        child.stdout?.pause()
        opts.signal?.addEventListener("abort", resume, { once: true })
        void taken.then(resume, resume).finally(() => opts.signal?.removeEventListener("abort", resume))
        if (opts.signal?.aborted) resume()
      })
      child.stderr?.setEncoding("utf8")
      child.stderr?.on("data", (d: string) => {
        stderr += d
        opts.onStderr?.(d)
      })
      if (opts.heartbeat) {
        child.stdin?.on("error", () => {})
        beat = setInterval(() => child.stdin?.write("\n"), HEARTBEAT_MS)
      }
      child.on("error", () => finish(-1))
      child.on("close", (code) => finish(code ?? -1))
    }),
  )
}

const FIRST_READ = 64 * 1024

async function readUpTo(path: string, maxBytes: number): Promise<string | null> {
  const file = await open(path)
  try {
    const { size } = await file.stat()
    let bytes = Buffer.allocUnsafe(Math.min(Math.max(size, FIRST_READ), maxBytes) + 1)
    for (let got = 0; ; ) {
      const { bytesRead } = await file.read(bytes, got, bytes.length - got, null)
      if (bytesRead === 0) return bytes.toString("utf8", 0, got)
      got += bytesRead
      if (got > maxBytes) return null
      if (got === bytes.length) bytes = Buffer.concat([bytes], Math.min(got * 2, maxBytes + 1))
    }
  } finally {
    await file.close()
  }
}

const READ_UP_TO = 'head -c "$2" < "$1" && [ "$(tail -c "+$(($2 + 1))" < "$1" | head -c 1 | wc -c)" -eq 0 ]'

export class LocalExecHost implements ExecHost {
  readonly isRemote = false

  run(argv: readonly string[], opts: ExecOpts = {}): Promise<ExecResult> {
    return spawnCollect(argv, {
      cwd: opts.cwd,
      env: opts.env ? { ...process.env, ...opts.env } : process.env,
      signal: opts.signal,
      onStderr: opts.onStderr,
      onStdout: opts.onStdout,
    })
  }

  async exists(path: string): Promise<boolean> {
    return existsSync(path)
  }
  async mkdirp(path: string): Promise<void> {
    await mkdir(path, { recursive: true })
  }
  async readFile(path: string, maxBytes?: number): Promise<string | null> {
    try {
      return maxBytes === undefined ? await readFileAsync(path, "utf8") : await readUpTo(path, maxBytes)
    } catch {
      return null
    }
  }
  async readdir(path: string): Promise<string[]> {
    try {
      return await readdirAsync(path)
    } catch {
      return []
    }
  }
  wrapCommand(command: string): string {
    return command
  }
  ensureReady(): void {}
}

export type Spawner = (argv: readonly string[], env?: Record<string, string>) => ExecResult

export type AsyncSpawner = (
  argv: readonly string[],
  env?: Record<string, string>,
  opts?: Pick<ExecOpts, "signal" | "onStderr" | "onStdout">,
) => Promise<ExecResult>

const defaultSpawner: Spawner = (argv, env) => {
  const [cmd, ...rest] = argv
  const proc = spawnSync(cmd ?? "", rest, {
    env: env ? { ...process.env, ...env } : process.env,
    encoding: "utf8",
    shell: false,
  })
  return { stdout: proc.stdout ?? "", stderr: proc.stderr ?? "", exitCode: proc.status ?? -1 }
}

const defaultAsyncSpawner: AsyncSpawner = (argv, env, opts) =>
  spawnCollect(argv, {
    env: env ? { ...process.env, ...env } : process.env,
    signal: opts?.signal,
    onStderr: opts?.onStderr,
    onStdout: opts?.onStdout,
    heartbeat: opts?.signal !== undefined,
  })

const OWN_255 = '"$@"; c=$?; [ "$c" -ne 255 ] || exit 254; exit "$c"'

export class RemoteExecHost implements ExecHost {
  readonly isRemote = true
  private masterUp = false
  private readonly spawnAsync: AsyncSpawner

  constructor(
    private readonly spec: RemoteSpec,
    private readonly spawn: Spawner = defaultSpawner,
    spawnAsync?: AsyncSpawner,
  ) {
    this.spawnAsync =
      spawnAsync ?? (this.spawn === defaultSpawner ? defaultAsyncSpawner : async (argv, env) => this.spawn(argv, env))
  }

  ensureReady(): void {
    if (this.masterUp) return
    const check = this.spawn([...sshConnectArgs(this.spec, { batch: true }), "-O", "check"])
    if (check.exitCode === 0) {
      this.masterUp = true
      return
    }
    const base = [...sshConnectArgs(this.spec, { batch: this.spec.auth.kind !== "password" }), "-fN"]
    if (this.spec.auth.kind === "password") {
      const pw = this.spec.auth.getPassword()
      if (pw != null) {
        this.spawn(["sshpass", "-e", ...base], { SSHPASS: pw })
        this.masterUp = true
        return
      }
    }
    this.spawn(base)
    this.masterUp = true
  }

  async run(argv: readonly string[], opts: ExecOpts = {}): Promise<ExecResult> {
    this.ensureReady()
    const remote = opts.signal
      ? remoteShellCommand(`${remoteEnvPrefix(opts.env)}${stoppableCommand(argv)}`, opts.cwd)
      : remoteCommandText(opts.tellLost ? ["sh", "-c", OWN_255, "sh", ...argv] : argv, opts)
    const result = await this.spawnAsync([...sshConnectArgs(this.spec, { batch: true }), remote], undefined, {
      signal: opts.signal,
      onStderr: opts.onStderr,
      onStdout: opts.onStdout,
    })
    if (result.exitCode === 255) this.masterUp = false
    return result
  }

  async exists(path: string): Promise<boolean> {
    return (await this.run(["test", "-e", path])).exitCode === 0
  }
  async mkdirp(path: string): Promise<void> {
    await this.run(["mkdir", "-p", path])
  }
  async readFile(path: string, maxBytes?: number): Promise<string | null> {
    const r = await this.run(
      maxBytes === undefined ? ["cat", path] : ["sh", "-c", READ_UP_TO, "sh", path, String(maxBytes)],
    )
    return r.exitCode === 0 ? r.stdout : null
  }
  async readdir(path: string): Promise<string[]> {
    const r = await this.run(["ls", "-1A", path])
    if (r.exitCode !== 0) return []
    return r.stdout.split("\n").filter((s) => s.length > 0)
  }

  wrapCommand(command: string, opts: { tty?: boolean; cwd?: string } = {}): string {
    const remote = remoteShellCommand(command, opts.cwd)
    const connect = sshConnectArgs(this.spec, { tty: opts.tty }).map(shToken).join(" ")
    return `${connect} ${shQuote(remote)}`
  }
}
