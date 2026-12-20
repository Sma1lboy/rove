import { type ChildProcess, spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { constants, homedir } from "node:os"
import type { ExecRequest } from "./wire.ts"

export const EXEC_TIMED_OUT = 124
export const EXEC_FAILED = 255
const MAX_TIMEOUT_MS = 24 * 60 * 60_000
const KILL_GRACE_MS = 2_000
const STDIN_HIGH_WATER = 64 * 1024 * 1024

export interface ExecSink {
  readonly data: (chunk: Buffer, stderr: boolean) => void
  readonly exit: (code: number, why?: string) => void
  readonly congested: () => boolean
}

export interface RunningExec {
  write(chunk: Buffer): void
  end(): void
  kill(): void
}

export function parseExecRequest(raw: unknown): ExecRequest | null {
  const req = raw && typeof raw === "object" ? (raw as { cmd?: unknown; cwd?: unknown; timeoutMs?: unknown }) : {}
  if (typeof req.cmd !== "string" || req.cmd === "") return null
  if (req.cwd !== undefined && (typeof req.cwd !== "string" || req.cwd === "")) return null
  const timeout = req.timeoutMs
  if (timeout !== undefined && (typeof timeout !== "number" || !(timeout > 0) || timeout > MAX_TIMEOUT_MS)) return null
  return {
    cmd: req.cmd,
    ...(typeof req.cwd === "string" ? { cwd: req.cwd } : {}),
    ...(timeout !== undefined ? { timeoutMs: timeout } : {}),
  }
}

function signalCode(signal: NodeJS.Signals | null): number {
  return 128 + ((signal && constants.signals[signal]) || 0)
}

function spawnFailure(err: unknown, req: ExecRequest): string {
  if (req.cwd && !existsSync(req.cwd)) return `no directory ${req.cwd} on that computer`
  return err instanceof Error ? err.message : String(err)
}

export function startExec(req: ExecRequest, sink: ExecSink): RunningExec {
  const windows = process.platform === "win32"
  let child: ChildProcess
  let done = false
  let why: string | undefined
  let forced: number | undefined
  const finish = (code: number, message?: string): void => {
    if (done) return
    done = true
    clearTimeout(timer)
    sink.exit(code, message)
  }
  const kill = (): void => {
    if (done || !child?.pid) return
    const signal = (name: NodeJS.Signals): void => {
      try {
        if (windows) child.kill(name)
        else process.kill(-(child.pid as number), name)
      } catch {}
    }
    signal("SIGTERM")
    setTimeout(() => signal("SIGKILL"), KILL_GRACE_MS).unref?.()
  }
  const timer = setTimeout(() => {
    why = `timed out after ${Math.round((req.timeoutMs ?? 0) / 1000)}s`
    forced = EXEC_TIMED_OUT
    kill()
  }, req.timeoutMs ?? MAX_TIMEOUT_MS)
  timer.unref?.()
  try {
    child = windows
      ? spawn(process.env.ComSpec ?? "cmd.exe", ["/d", "/s", "/c", req.cmd], {
          cwd: req.cwd ?? homedir(),
          windowsVerbatimArguments: true,
          windowsHide: true,
        })
      : spawn("/bin/sh", ["-c", req.cmd], { cwd: req.cwd ?? homedir(), detached: true })
  } catch (err) {
    finish(EXEC_FAILED, spawnFailure(err, req))
    return { write: () => {}, end: () => {}, kill: () => {} }
  }
  const pipe = (stream: NodeJS.ReadableStream | null, stderr: boolean): void => {
    stream?.on("data", (chunk: Buffer) => {
      sink.data(chunk, stderr)
      if (!sink.congested()) return
      stream.pause()
      const wait = setInterval(() => {
        if (!done && sink.congested()) return
        clearInterval(wait)
        stream.resume()
      }, 50)
    })
  }
  pipe(child.stdout, false)
  pipe(child.stderr, true)
  child.stdin?.on("error", () => {})
  child.on("error", (err) => finish(EXEC_FAILED, spawnFailure(err, req)))
  child.on("close", (code, signal) => finish(forced ?? code ?? signalCode(signal), why))
  return {
    write: (chunk) => {
      if (done || !child.stdin || child.stdin.destroyed) return
      child.stdin.write(chunk)
      if (child.stdin.writableLength <= STDIN_HIGH_WATER) return
      why = "the command stopped reading its input"
      forced = EXEC_FAILED
      kill()
    },
    end: () => child.stdin?.end(),
    kill,
  }
}
