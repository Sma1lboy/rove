import { pastePromptWhenEngineUp } from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { logClientError } from "@sma1lboy/rove-daemon/client/client-log.ts"
import type { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { reattachPtySession } from "@sma1lboy/rove-daemon/client/pty-reattach.ts"
import {
  PTY_WRITE_FAILED,
  type PtyOpenResult,
  type PtyWriteResult,
} from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { SerializeAddon } from "@xterm/addon-serialize"
import {
  getMachinePtyClient,
  getSharedPtyClient,
  rejoinSharedPtyClient,
  routeAdd,
  routeCount,
  routeRemove,
} from "./pty-hosted-client"
import type { ParkedScreen, PtyDetachOpts, TaskPtyOpts } from "./pty-types"
import { XtermTaskPty } from "./pty-xterm-base"
import { type SessionRecovery, sessionRecovery } from "./session-recovery"
import { xtermCursorHidden } from "./xterm-refresh"

export { warmHostedShell } from "./pty-hosted-client"

const WIGGLE_MIN_GAP_MS = 150

export class HostedTaskPty extends XtermTaskPty {
  private client: RoveDaemonClient | null = null
  private recovery: SessionRecovery = null
  private recoveryListeners = new Set<(state: SessionRecovery) => void>()
  onRecovery(listener: (state: SessionRecovery) => void): () => void {
    this.recoveryListeners.add(listener)
    listener(this.recovery)
    return () => {
      this.recoveryListeners.delete(listener)
    }
  }

  currentRecovery(): SessionRecovery {
    return this.recovery
  }

  private opened = false
  private pendingInput: string[] = []
  private pendingResize: { cols: number; rows: number } | null = null
  private unsubs: (() => void)[] = []
  deadOnAttach = false
  lostMachine: string | undefined
  private sessionPid: number | null | undefined = undefined
  private pendingExitPid: number | null = null

  get shellPid(): number | null {
    return this.machine ? null : (this.sessionPid ?? null)
  }
  private machine: string | undefined
  private readonly serializer = new SerializeAddon()
  private hostOffset: number | null = null
  private held: { data: string; offset: number }[] | null = []
  private killRequested = false

  constructor(opts: TaskPtyOpts) {
    super(opts, { respondToDefaultColorQueries: false })
    this.term.loadAddon(this.serializer)
    void this.openRemote(opts)
  }

  private static createdFresh(res: PtyOpenResult): boolean {
    return res.alive && (res.created ?? res.replay.length === 0)
  }

  private async openRemote(opts: TaskPtyOpts): Promise<void> {
    try {
      this.machine = opts.machine
      const client = opts.machine ? await getMachinePtyClient(opts.machine) : await getSharedPtyClient()
      if (this.killed) {
        if (this.killRequested) void client.request("pty.kill", { key: this.taskId }).catch(() => {})
        return
      }
      this.client = client
      if (opts.machine) {
        const { sessions } = await client.request<{ sessions: ReadonlyArray<{ key: string }> }>("pty.list")
        if (!sessions.some((s) => s.key === this.taskId)) {
          this.remoteGone()
          return
        }
      }
      routeAdd(this)
      this.watchHost(client)
      const res = await client.request<PtyOpenResult>("pty.open", {
        key: this.taskId,
        cwd: this.cwd,
        command: opts.machine ? undefined : opts.command,
        shell: opts.machine ? undefined : opts.shell,
        cols: this.cols,
        rows: this.rows,
        defaultColors: opts.defaultColors,
        sinceOffset: opts.restore?.byteOffset,
        sincePid: opts.restore?.pid ?? undefined,
        answersQueries: true,
      })
      if (this.killed) {
        if (this.killRequested) void client.request("pty.kill", { key: this.taskId }).catch(() => {})
        return
      }
      this.recovery = sessionRecovery(res)
      for (const listener of this.recoveryListeners) listener(this.recovery)
      this.sessionPid = res.pid ?? null
      this.hostOffset = res.offset ?? null
      const restored =
        opts.restore !== undefined &&
        res.sinceValid === true &&
        res.created !== true &&
        (res.pid ?? null) === opts.restore.pid
      if (restored && opts.restore) {
        await this.restoreParked(opts.restore, Buffer.from(res.replay, "base64"))
        if (this.killed) return
      } else if (res.replay.length > 0) {
        this.feedReplay(Buffer.from(res.replay, "base64"))
      }
      this.releaseHeld(res.offset)
      this.opened = true
      if (this.pendingResize) {
        const { cols, rows } = this.pendingResize
        this.pendingResize = null
        this.sendResize(cols, rows)
      }
      const fresh = HostedTaskPty.createdFresh(res)
      if (opts.initialInput && fresh && !opts.machine) this.sendInput(opts.initialInput)
      if (opts.firstMessage && fresh && !opts.machine) {
        void pastePromptWhenEngineUp(client, this.taskId, opts.engineBin, opts.firstMessage, {
          vendor: opts.engineVendor,
          menuTimeoutMs: Number.POSITIVE_INFINITY,
        }).catch((err) => logClientError("pty-hosted", err))
      }
      for (const data of this.pendingInput.splice(0)) this.sendInput(data)
      const exitedEarly = this.takeParkedExit()
      if (!res.alive) {
        this.deadOnAttach = res.replay.length > 0 || restored
        this.remoteGone()
      } else if (exitedEarly) {
        this.remoteGone()
      } else if (res.replay.length > 0 && !restored) {
        this.sendResize(this.cols, Math.max(1, this.rows - 1))
        await Promise.all([this.nextDataOrTimeout(500), new Promise((r) => setTimeout(r, WIGGLE_MIN_GAP_MS))])
        if (!this.killed) this.sendResize(this.cols, this.rows)
      }
    } catch (err) {
      logClientError("pty-hosted", err)
      this.linkLost()
    }
  }

  private releaseHeld(replayedTo: number | undefined): void {
    const held = this.held ?? []
    this.held = null
    for (const frame of held) if (replayedTo === undefined || frame.offset > replayedTo) this.feedFrame(frame.data)
  }

  private takeParkedExit(): boolean {
    const pid = this.pendingExitPid
    this.pendingExitPid = null
    return pid !== null && pid === this.sessionPid
  }

  private watchHost(client: RoveDaemonClient): void {
    this.unsubs.push(client.onLifecycle("close", () => this.hostClosed()))
  }

  private hostClosed(): void {
    const pid = this.sessionPid
    if (!this.opened || typeof pid !== "number" || this.hostOffset === null) {
      this.linkLost()
      return
    }
    void this.reattach(pid).catch((err) => {
      logClientError("pty-hosted", err)
      this.linkLost()
    })
  }

  private async reattach(pid: number): Promise<void> {
    this.opened = false
    this.client = null
    this.held = []
    for (const unsub of this.unsubs.splice(0)) unsub()
    const machine = this.machine
    const found = await reattachPtySession({
      connect: () => (machine ? getMachinePtyClient(machine) : rejoinSharedPtyClient()),
      key: this.taskId,
      pid,
      cancelled: () => this.killed && !this.killRequested,
      open: () => ({
        key: this.taskId,
        cwd: this.cwd,
        cols: this.cols,
        rows: this.rows,
        sinceOffset: this.hostOffset,
        sincePid: pid,
        answersQueries: true,
      }),
    })
    if (this.killed) {
      this.held = null
      const verb = this.killRequested ? "pty.kill" : routeCount(this.taskId) === 0 ? "pty.detach" : null
      if (verb) void found?.client.request(verb, { key: this.taskId }).catch(() => {})
      return
    }
    if (!found) {
      this.linkLost()
      return
    }
    const { client, res } = found
    this.client = client
    this.watchHost(client)
    if (!res.sinceValid) this.feedReplay("\x1bc")
    if (res.replay.length > 0) this.feedReplay(Buffer.from(res.replay, "base64"))
    this.hostOffset = res.offset ?? 0
    this.releaseHeld(this.hostOffset)
    this.opened = true
    this.pendingResize = null
    this.sendResize(this.cols, this.rows)
    for (const data of this.pendingInput.splice(0)) this.sendInput(data)
    if (this.takeParkedExit()) this.remoteGone()
  }

  protected transportWrite(data: string): void {
    if (!this.opened) {
      this.pendingInput.push(data)
      return
    }
    this.sendInput(data)
  }

  protected transportResize(cols: number, rows: number): void {
    if (!this.opened) {
      this.pendingResize = { cols, rows }
      return
    }
    this.sendResize(cols, rows)
  }

  protected transportKill(): void {
    this.killRequested = true
    const client = this.client
    if (client) void client.request("pty.kill", { key: this.taskId }).catch(() => {})
    this.cleanup()
  }

  override kill(): void {
    if (this.killed) {
      void this.client?.request("pty.kill", { key: this.taskId }).catch(() => {})
      return
    }
    super.kill()
  }

  capturePark(): ParkedScreen | null {
    if (this.killed || !this.opened || this.hostOffset === null || this.sessionPid === undefined) return null
    try {
      return {
        serialized: Buffer.from(this.serializer.serialize({ scrollback: this.scrollback }), "utf8").toString(),
        title: this.windowTitle,
        cursorHidden: xtermCursorHidden(this.term),
        cols: this.cols,
        rows: this.rows,
        byteOffset: this.hostOffset,
        pid: this.sessionPid,
      }
    } catch {
      return null
    }
  }

  private async restoreParked(state: ParkedScreen, delta: Buffer): Promise<void> {
    const targetCols = this.cols
    const targetRows = this.rows
    if (state.cols !== targetCols || state.rows !== targetRows) this.resizeEmulator(state.cols, state.rows)
    this.feedReplay(state.serialized + (state.cursorHidden ? "\x1b[?25l" : ""))
    if (delta.byteLength > 0) this.feedReplay(delta)
    await new Promise<void>((resolve) => {
      const off = this.onExit(resolve)
      this.term.write("", () => {
        off()
        resolve()
      })
    })
    if (!this.killed && (this.cols !== targetCols || this.rows !== targetRows)) {
      this.resizeEmulator(targetCols, targetRows)
    }
  }

  detach(opts: PtyDetachOpts = {}): void {
    const client = this.client
    this.cleanup()
    const siblings = routeCount(this.taskId)
    if (client && siblings === 0) {
      void client
        .request("pty.detach", {
          key: this.taskId,
          parked: opts.parked === true,
          parkedScreenBytes: opts.parkedScreenBytes,
        })
        .catch(() => {})
    }
    this.silentDispose()
  }

  private sendInput(data: string): void {
    const client = this.client
    void client?.request<PtyWriteResult | undefined>("pty.write", { key: this.taskId, data }).then(
      (reply) => {
        if (reply?.written === false) this.pendingInput.push(data)
      },
      (err: unknown) => {
        if (client !== this.client) return
        if (!(err instanceof Error && err.name === PTY_WRITE_FAILED)) this.linkLost()
      },
    )
  }

  protected sendResize(cols: number, rows: number): void {
    void this.client?.request("pty.resize", { key: this.taskId, cols, rows }).catch(() => {})
  }

  private dataWaiter: (() => void) | null = null

  private _lastOutputAt: number | null = null

  lastOutputAtMs(): number | null {
    return this._lastOutputAt
  }

  protected nextDataOrTimeout(ms: number): Promise<void> {
    return new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        this.dataWaiter = null
        resolve()
      }, ms)
      this.dataWaiter = () => {
        this.dataWaiter = null
        clearTimeout(timer)
        resolve()
      }
    })
  }

  feedFrame(dataB64: string, offset = 0): void {
    if (this.held) {
      this.held.push({ data: dataB64, offset })
      return
    }
    this.dataWaiter?.()
    this._lastOutputAt = Date.now()
    const buf = Buffer.from(dataB64, "base64")
    if (this.hostOffset !== null) this.hostOffset += buf.byteLength
    this.feed(buf)
  }

  remoteExited(pid: number | null | undefined): void {
    if (this.killed) return
    if (pid === undefined) {
      this.remoteGone()
      return
    }
    if (this.sessionPid === undefined || this.held) {
      this.pendingExitPid = pid
      return
    }
    if (pid !== null && pid === this.sessionPid) this.remoteGone()
  }

  private linkLost(): void {
    if (!this.killed) this.lostMachine = this.machine
    this.remoteGone()
  }

  remoteGone(): void {
    this.cleanup()
    this.markDead(false)
  }

  private cleanup(): void {
    routeRemove(this)
    for (const unsub of this.unsubs.splice(0)) {
      try {
        unsub()
      } catch {}
    }
  }
}
