import { spawn } from "node:child_process"
import { embeddedTerminalEnv } from "@sma1lboy/rove-daemon/daemon/pty-env"
import type { TerminalInputModes } from "./keys-pure"
import {
  type CursorPos,
  DEFAULT_COLS,
  DEFAULT_ROWS,
  type DataListener,
  PIPE_SCROLLBACK_LIMIT,
  type TaskPtyLike,
  type TaskPtyOpts,
  type TerminalRow,
  type TerminalSnapshotWindow,
  defaultShell,
  extractOscTitle,
  resolveArgv,
} from "./pty-types"
import { parseAnsiSnapshot } from "./sgr"

export class PipeTaskPty implements TaskPtyLike {
  readonly taskId: string
  readonly cwd: string
  private readonly proc: ReturnType<typeof spawn>
  private readonly listeners = new Set<DataListener>()
  private buffer = ""
  private _killed = false
  private _title: string | null = null
  private readonly exitListeners = new Set<() => void>()
  private readonly titleListeners = new Set<(title: string) => void>()
  private cols: number
  private rows: number

  constructor(opts: TaskPtyOpts) {
    this.taskId = opts.taskId
    this.cwd = opts.cwd
    this.cols = opts.cols ?? DEFAULT_COLS
    this.rows = opts.rows ?? DEFAULT_ROWS

    const argv = resolveArgv(opts)
    const exe = argv[0] ?? defaultShell()
    const args = argv.slice(1)
    this.proc = spawn(exe, args, {
      cwd: opts.cwd,
      env: embeddedTerminalEnv(process.env, {
        TERM: process.env.TERM ?? "xterm-256color",
        COLUMNS: String(this.cols),
        LINES: String(this.rows),
        ROVE_TERMINAL_PIPE: "1",
      }),
      stdio: ["pipe", "pipe", "pipe"],
    })

    this.proc.stdout?.setEncoding("utf8")
    this.proc.stderr?.setEncoding("utf8")
    this.proc.stdout?.on("data", (chunk: string) => this.append(chunk))
    this.proc.stderr?.on("data", (chunk: string) => this.append(chunk))
    this.proc.stdin?.on("error", () => this.markDead(false))
    this.proc.on("error", (err) => {
      this.append(`\n[Rove terminal] failed to start shell: ${err.message}\n`)
      this.markDead(false)
    })
    this.proc.on("exit", () => this.markDead(false))
    this.proc.unref?.()
    if (opts.initialInput) this.write(opts.initialInput)
  }

  get killed(): boolean {
    return this._killed
  }

  write(data: string): void {
    if (this._killed || data.length === 0) return
    const stdin = this.proc.stdin
    if (!stdin || stdin.destroyed) return
    const bytes = data.replace(/\r/g, "\n")
    try {
      stdin.write(bytes)
    } catch {
      this.markDead(false)
    }
  }

  inputModes(): TerminalInputModes {
    return { applicationCursorKeys: false, applicationKeypad: false }
  }

  onData(cb: DataListener): () => void {
    this.listeners.add(cb)
    if (this.buffer !== "") {
      try {
        cb(this.capture(), null, null)
      } catch {}
    }
    return () => {
      this.listeners.delete(cb)
    }
  }

  resize(cols: number, rows: number): void {
    if (this._killed) return
    this.cols = cols
    this.rows = rows
  }

  capture(): readonly TerminalRow[] {
    return parseAnsiSnapshot(this.buffer)
  }

  captureCursor(): CursorPos | null {
    return null
  }

  captureWindow(): TerminalSnapshotWindow | null {
    return null
  }

  kill(): void {
    if (this._killed) return
    this.markDead(true)
  }

  private append(chunk: string): void {
    if (this._killed) return
    this.buffer += chunk
    if (this.buffer.length > PIPE_SCROLLBACK_LIMIT) {
      this.buffer = this.buffer.slice(this.buffer.length - PIPE_SCROLLBACK_LIMIT)
    }
    const title = extractOscTitle(chunk)
    if (title && title !== this._title) {
      this._title = title
      for (const cb of this.titleListeners) {
        try {
          cb(title)
        } catch {}
      }
    }
    const rows = this.capture()
    for (const cb of this.listeners) {
      try {
        cb(rows, null, null)
      } catch {}
    }
  }

  private markDead(killProcess: boolean): void {
    if (this._killed) return
    this._killed = true
    if (killProcess) {
      try {
        this.proc.kill("SIGTERM")
      } catch {}
    }
    const exitCbs = [...this.exitListeners]
    this.listeners.clear()
    this.exitListeners.clear()
    for (const cb of exitCbs) {
      try {
        cb()
      } catch {}
    }
  }

  paste(text: string): void {
    this.write(text)
  }

  wheel(): boolean {
    return false
  }

  click(): boolean {
    return false
  }

  onExit(cb: () => void): () => void {
    if (this._killed) {
      cb()
      return () => {}
    }
    this.exitListeners.add(cb)
    return () => {
      this.exitListeners.delete(cb)
    }
  }

  onTitleChange(cb: (title: string) => void): () => void {
    this.titleListeners.add(cb)
    if (this._title) {
      try {
        cb(this._title)
      } catch {}
    }
    return () => {
      this.titleListeners.delete(cb)
    }
  }
}
