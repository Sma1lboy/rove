import { readdirSync } from "node:fs"
import { isatty } from "node:tty"
import { taskkillProcessTree } from "../infra/process-tree.ts"
import { PTY_JOB_ENV, PTY_JOB_OWNER_ENV, newPtyJobName } from "./win-pty-job.ts"

export interface PtyExit {
  readonly code: number | null
  readonly signal: string | null
}

export interface PtyChild {
  readonly pid: number
  readonly exited: Promise<PtyExit>
  write(data: string): void
  resize(cols: number, rows: number): void
  close(): void
  kill(signal: NodeJS.Signals): void
  readonly endTree?: () => Promise<string>
  readonly handoff?: PtyHandoffSource
}

export interface PtyHandoffSource {
  readonly fds: readonly number[]
  readonly slavePath?: string
  release(): void
}

export interface PtySpawnRequest {
  readonly argv: readonly string[]
  readonly cwd: string
  readonly env: Record<string, string | undefined>
  readonly cols: number
  readonly rows: number
  onData(data: string | Uint8Array): void
}

export type PtyDriver = (request: PtySpawnRequest) => PtyChild

const TERMINAL_NAME = "xterm-256color"

export interface BunTerminalHandle {
  write(data: string): void
  resize(cols: number, rows: number): void
  close(): void
}

export interface BunTerminalProc {
  readonly pid: number
  readonly exited: Promise<unknown>
  readonly exitCode?: number | null
  readonly signalCode?: string | null
  readonly terminal?: BunTerminalHandle
  kill(signal: NodeJS.Signals): void
}

export interface BunTerminalOptions {
  cwd: string
  env: Record<string, string | undefined>
  terminal: { cols: number; rows: number; name: string; data: (terminal: unknown, data: Uint8Array) => void }
}

export type BunTerminalSpawn = (argv: string[], options: BunTerminalOptions) => BunTerminalProc

export function bunTerminalDriver(spawn?: BunTerminalSpawn): PtyDriver {
  const spawnTerminal =
    spawn ??
    // biome-ignore lint/suspicious/noExplicitAny: `terminal` is absent from Bun's public SpawnOptions type.
    ((argv, options) => (Bun.spawn as any)(argv, options) as BunTerminalProc)
  return (request) => {
    const before = process.platform === "win32" ? null : openFds()
    const proc = spawnTerminal([...request.argv], {
      cwd: request.cwd,
      env: request.env,
      terminal: {
        cols: request.cols,
        rows: request.rows,
        name: TERMINAL_NAME,
        data: (_terminal: unknown, data: Uint8Array) => request.onData(data),
      },
    })
    const fds = before ? [...openFds()].filter((fd) => !before.has(fd) && isatty(fd)) : []
    return {
      pid: proc.pid,
      exited: proc.exited.then(
        () => ({ code: proc.exitCode ?? null, signal: proc.signalCode ?? null }),
        () => ({ code: null, signal: null }),
      ),
      write: (data) => proc.terminal?.write(data),
      resize: (cols, rows) => proc.terminal?.resize(cols, rows),
      close: () => proc.terminal?.close(),
      kill: (signal) => proc.kill(signal),
      ...(fds.length > 0 ? { handoff: { fds, release: () => proc.terminal?.close() } } : {}),
    }
  }
}

function openFds(): Set<number> {
  try {
    return new Set(readdirSync("/dev/fd").map(Number))
  } catch {
    return new Set()
  }
}

export interface NodePtyChild {
  readonly pid: number
  onData(listener: (data: string) => void): unknown
  onExit(listener: (event: { exitCode: number }) => void): unknown
  write(data: string): void
  resize(cols: number, rows: number): void
  kill(): void
}

export type NodePtySpawn = (
  file: string,
  args: readonly string[],
  options: { name: string; cols: number; rows: number; cwd: string; env: Record<string, string> },
) => NodePtyChild

export interface NodePtyJobOptions {
  readonly launcher: string
  readonly owner: string
}

export type NodePtyJobSource = NodePtyJobOptions | (() => NodePtyJobOptions | undefined)

export async function nodePtyDriver(
  spawn?: NodePtySpawn,
  endTree: (pid: number, shellFile?: string) => Promise<string> = taskkillProcessTree,
  job?: NodePtyJobSource,
): Promise<PtyDriver> {
  const spawnPty = spawn ?? ((await import("node-pty")).spawn as unknown as NodePtySpawn)
  return (request) => {
    const [file, ...args] = request.argv
    const env = Object.fromEntries(
      Object.entries(request.env).filter((entry): entry is [string, string] => entry[1] !== undefined),
    )
    const resolvedJob = typeof job === "function" ? job() : job
    const [spawnFile, spawnArgs, spawnEnv] = resolvedJob
      ? [
          resolvedJob.launcher,
          [file ?? "", ...args],
          { ...env, [PTY_JOB_ENV]: newPtyJobName(), [PTY_JOB_OWNER_ENV]: resolvedJob.owner },
        ]
      : [file ?? "", args, env]
    const child = spawnPty(spawnFile, spawnArgs, {
      name: TERMINAL_NAME,
      cols: request.cols,
      rows: request.rows,
      cwd: request.cwd,
      env: spawnEnv,
    })
    let settle: (exit: PtyExit) => void = () => {}
    const exited = new Promise<PtyExit>((resolve) => {
      settle = resolve
    })
    child.onData((data) => request.onData(data))
    child.onExit(({ exitCode }) => settle({ code: exitCode, signal: null }))
    return {
      pid: child.pid,
      exited,
      write: (data) => child.write(data),
      resize: (cols, rows) => child.resize(cols, rows),
      close: () => {},
      kill: () => child.kill(),
      endTree: () => endTree(child.pid, file),
    }
  }
}
