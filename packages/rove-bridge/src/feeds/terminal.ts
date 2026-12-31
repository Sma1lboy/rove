import { type CardPress, type CardSeen, pressCard, readCard } from "@sma1lboy/rove-core/engine/screen/press-card.ts"
import { withDeliveryLock } from "@sma1lboy/rove-core/engine/session/delivery-lock.ts"
import { writeHostedPrompt } from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { bracketedPasteActive, encodePaste } from "@sma1lboy/rove-core/engine/session/paste-readiness.ts"
import { reattachPtySession } from "@sma1lboy/rove-daemon/client/pty-reattach.ts"
import type {
  PtyDataEventPayload,
  PtyExitEventPayload,
  PtyOpenResult,
  PtyPeekResult,
  PtySizeEventPayload,
} from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { PtySessionInfo } from "@sma1lboy/rove-daemon/daemon/pty/pty-host.ts"
import { tracePerf } from "../ops/session/swr-cache.ts"
import { BridgeError, type Pasted, pushEvent } from "../transport/protocol.ts"
import type { PaneReader } from "./agent-pane.ts"
import { TermFlow } from "./terminal-flow.ts"

export interface PtyHostClient {
  request<T = unknown>(
    name:
      | "pty.list"
      | "pty.open"
      | "pty.peek"
      | "pty.write"
      | "pty.writeIf"
      | "pty.resize"
      | "pty.colors"
      | "pty.detach",
    payload?: unknown,
  ): Promise<T>
  on(name: "pty.data" | "pty.exit" | "pty.size", handler: (frame: { payload: unknown }) => void): () => void
  connect?(): Promise<void>
  onLifecycle?(name: "close", handler: () => void): () => void
  close(): void
}

export interface AttachResult {
  readonly stream: string
  readonly alive: boolean
  readonly replay: string
  readonly restored?: true
  readonly cols?: number
  readonly rows?: number
}

const SIZE_POLL_MS = 1000

interface Attached {
  readonly cwd: string
  pid?: number
  offset: number
  held: Array<{ readonly data: string; readonly offset: number }> | null
  exit?: { readonly code: number | null }
  unwritten?: string[]
  flushing?: boolean
}

export class TerminalForwarder {
  private readonly attached = new Map<string, Attached>()
  private readonly offs: Array<() => void> = []
  private readonly flow: TermFlow
  private readonly polled = new Map<string, { cols?: number; rows?: number; offset: number }>()
  private pollTimer: ReturnType<typeof setInterval> | null = null

  constructor(
    private readonly pty: PtyHostClient,
    private readonly send: (frame: string) => void,
    private readonly pollMs = SIZE_POLL_MS,
  ) {
    this.flow = new TermFlow({
      forward: (stream, data) => this.send(pushEvent("term.data", { stream, data })),
      reset: (stream, replay) => this.send(pushEvent("term.reset", { stream, replay })),
      peek: (stream) => this.pty.request<PtyPeekResult>("pty.peek", { key: stream, preamble: true }),
    })
    this.offs.push(
      pty.on("pty.data", (frame) => {
        const { key, data, offset } = frame.payload as PtyDataEventPayload
        const s = this.attached.get(key)
        if (!s) return
        if (s.held) s.held.push({ data, offset: offset ?? 0 })
        else {
          s.offset = offset ?? s.offset
          this.flow.data(key, data, offset)
        }
      }),
      pty.on("pty.exit", (frame) => {
        const { key, code } = frame.payload as PtyExitEventPayload
        const s = this.attached.get(key)
        if (!s) return
        if (s.held) s.exit = { code: code ?? null }
        else this.send(pushEvent("term.exit", { stream: key, code: code ?? null }))
      }),
      pty.on("pty.size", (frame) => {
        const { key, cols, rows } = frame.payload as PtySizeEventPayload
        this.stopPolling()
        if (this.attached.has(key)) this.send(pushEvent("term.size", { stream: key, cols, rows }))
      }),
    )
    const offClose = pty.onLifecycle?.("close", () => {
      for (const [stream, s] of this.attached) if (!s.held) void this.reattach(stream, s)
    })
    if (offClose) this.offs.push(offClose)
  }

  async attach(
    taskId: string,
    tabId: string,
    cwd: string,
    size?: { cols: number; rows: number },
    leafId?: string,
    acks = false,
    opts?: { readonly knownLive?: boolean },
  ): Promise<AttachResult> {
    const trace = process.env.ROVE_PERF_TRACE === "1"
    const t0 = trace ? performance.now() : 0
    const stream = leafId ? `${taskId}::${tabId}::${leafId}` : `${taskId}::${tabId}`
    if (!opts?.knownLive) {
      const { sessions } = await this.pty
        .request<{ sessions: readonly PtySessionInfo[] }>("pty.list")
        .catch((err: unknown) => {
          const code = err instanceof Error && "code" in err ? String(err.code) : ""
          if (code === "ENOENT" || code === "ECONNREFUSED") return { sessions: [] }
          throw err
        })
      const session = sessions.find((s) => s.key === stream)
      if (!session) throw new BridgeError("TAB_NOT_LIVE", `tab ${tabId} has no hosted session`)
      if (!session.alive && session.restored) {
        const peek = await this.pty.request<PtyPeekResult>("pty.peek", { key: stream })
        if (trace) tracePerf("term.attach", "restored", t0)
        return { stream, alive: false, restored: true, replay: peek.data }
      }
    }
    const entry: Attached = { cwd, offset: 0, held: null }
    this.attached.set(stream, entry)
    if (acks) this.flow.watch(stream)
    try {
      const open = await this.pty
        .request<PtyOpenResult>("pty.open", {
          key: stream,
          cwd,
          ...(size ? { cols: size.cols, rows: size.rows } : {}),
        })
        .catch((err: unknown) => {
          const code = err instanceof Error && "code" in err ? String(err.code) : ""
          if (code === "ENOENT" || code === "ECONNREFUSED") {
            throw new BridgeError("TAB_NOT_LIVE", `tab ${tabId} has no hosted session`)
          }
          throw err
        })
      entry.pid = open.pid ?? undefined
      entry.offset = Math.max(entry.offset, open.offset ?? 0)
      if (open.cols !== undefined) {
        if (trace) tracePerf("term.attach", opts?.knownLive ? "known-live" : "open", t0)
        return { stream, alive: open.alive, replay: open.replay, cols: open.cols, rows: open.rows }
      }
      const peek = await this.pty.request<PtyPeekResult>("pty.peek", { key: stream, sinceOffset: open.offset })
      if (!size && this.attached.has(stream)) this.poll(stream, peek)
      if (trace) tracePerf("term.attach", opts?.knownLive ? "known-live-peek" : "open-peek", t0)
      return { stream, alive: open.alive, replay: open.replay, cols: peek.cols, rows: peek.rows }
    } catch (err) {
      this.attached.delete(stream)
      this.flow.forget(stream)
      throw err
    }
  }

  async input(stream: string, data: string): Promise<void> {
    this.requireAttached(stream)
    const s = this.attached.get(stream)
    if (s && (s.flushing || (s.held && s.unwritten))) {
      s.unwritten = [...(s.unwritten ?? []), data]
      return
    }
    const reply = await this.pty.request<{ written?: boolean }>("pty.write", { key: stream, data })
    if (reply?.written === false && s) s.unwritten = [...(s.unwritten ?? []), data]
  }

  readCard(stream: string, protocol: string | undefined, known?: string): Promise<CardSeen> {
    this.requireAttached(stream)
    return readCard(this.pty, stream, protocol, known)
  }

  pressCard(stream: string, protocol: string | undefined, press: CardPress): ReturnType<typeof pressCard> {
    this.requireAttached(stream)
    return pressCard(this.pty, stream, protocol, press)
  }

  private async flush(stream: string, s: Attached): Promise<void> {
    if (s.flushing) return
    s.flushing = true
    while (s.unwritten?.length && !s.held && this.attached.get(stream) === s) {
      const reply = await this.pty
        .request<{ written?: boolean }>("pty.write", { key: stream, data: s.unwritten[0] })
        .catch(() => null)
      if (reply?.written === false) break
      s.unwritten = s.unwritten.slice(1)
    }
    if (!s.unwritten?.length) s.unwritten = undefined
    s.flushing = false
  }

  async paste(
    stream: string,
    text: string,
    readerOf: (pid: number, command: readonly string[]) => Promise<PaneReader>,
  ): Promise<Pasted> {
    const data = encodePaste(text.replaceAll("\x1b", "").replace(/\r?\n/g, "\r"), true)
    return withDeliveryLock(stream, async () => {
      const { sessions } = await this.pty.request<{ sessions: readonly PtySessionInfo[] }>("pty.list")
      const session = sessions.find((row) => row.key === stream)
      const reader = session?.alive && session.pid ? await readerOf(session.pid, session.command) : "none"
      if (reader !== "agent") return { pasted: false, reason: reader === "none" ? "no-agent" : "not-ready" }
      const peek = await this.pty.request<PtyPeekResult>("pty.peek", { key: stream, preamble: true })
      if (!peek.alive || !bracketedPasteActive(Buffer.from(peek.data, "base64").toString("latin1")))
        return { pasted: false, reason: "not-ready" }
      const reply = await this.pty.request<{ written?: boolean }>("pty.write", { key: stream, data })
      return reply.written === false ? { pasted: false, reason: "no-agent" } : { pasted: true }
    })
  }

  async submit(stream: string, prompt: string, vendor: string, engineBin: readonly string[]): Promise<boolean> {
    this.requireAttached(stream)
    return (await writeHostedPrompt(this.pty, stream, prompt, { ready: true, vendor, engineBin })) !== null
  }

  async resize(stream: string, cols: number, rows: number): Promise<void> {
    this.requireAttached(stream)
    await this.pty.request("pty.resize", { key: stream, cols, rows })
  }

  async colors(stream: string, foreground: string, background: string): Promise<object> {
    this.requireAttached(stream)
    await this.pty.request("pty.colors", { key: stream, defaultColors: { foreground, background } })
    return {}
  }

  ack(stream: string, chars: number): void {
    this.flow.ack(stream, chars)
  }

  async detach(stream: string): Promise<void> {
    if (!this.attached.delete(stream)) return
    this.polled.delete(stream)
    this.flow.forget(stream)
    await this.pty.request("pty.detach", { key: stream })
  }

  dispose(): void {
    for (const off of this.offs) off()
    for (const stream of this.attached.keys()) this.flow.forget(stream)
    this.attached.clear()
    this.stopPolling()
    this.pty.close()
  }

  private async reattach(stream: string, s: Attached): Promise<void> {
    s.held = []
    const current = (): boolean => this.attached.get(stream) === s
    const found =
      s.pid === undefined
        ? null
        : await reattachPtySession({
            connect: async () => {
              await this.pty.connect?.()
              return this.pty
            },
            key: stream,
            pid: s.pid,
            cancelled: () => !current(),
            open: () => ({ key: stream, cwd: s.cwd, sinceOffset: s.offset, sincePid: s.pid }),
          })
    if (!current()) {
      if (found && !this.attached.has(stream)) await this.pty.request("pty.detach", { key: stream }).catch(() => {})
      return
    }
    const held = s.held ?? []
    s.held = null
    if (!found) {
      this.attached.delete(stream)
      this.polled.delete(stream)
      this.flow.forget(stream)
      this.send(pushEvent("term.exit", { stream, code: s.exit?.code ?? null }))
      return
    }
    const { res } = found
    const offset = res.offset ?? 0
    s.offset = offset
    if (!res.sinceValid) this.send(pushEvent("term.reset", { stream, replay: res.replay }))
    else if (res.replay) this.flow.data(stream, res.replay, offset)
    for (const frame of held) {
      if (frame.offset <= offset) continue
      s.offset = frame.offset
      this.flow.data(stream, frame.data, frame.offset)
    }
    if (s.exit) this.send(pushEvent("term.exit", { stream, code: s.exit.code }))
    await this.flush(stream, s)
  }

  private poll(stream: string, seen: PtyPeekResult): void {
    this.polled.set(stream, { cols: seen.cols, rows: seen.rows, offset: seen.offset })
    this.pollTimer ??= setInterval(() => void this.pollSizes(), this.pollMs)
  }

  private stopPolling(): void {
    this.polled.clear()
    if (this.pollTimer) clearInterval(this.pollTimer)
    this.pollTimer = null
  }

  private async pollSizes(): Promise<void> {
    for (const [stream, last] of this.polled) {
      const peek = await this.pty
        .request<PtyPeekResult>("pty.peek", { key: stream, sinceOffset: last.offset })
        .catch(() => null)
      if (!peek || this.polled.get(stream) !== last) continue
      this.polled.set(stream, { cols: peek.cols, rows: peek.rows, offset: peek.offset })
      if (peek.cols && peek.rows && (peek.cols !== last.cols || peek.rows !== last.rows))
        this.send(pushEvent("term.size", { stream, cols: peek.cols, rows: peek.rows }))
    }
  }

  private requireAttached(stream: string): void {
    if (!this.attached.has(stream)) throw new BridgeError("NOT_ATTACHED", `not attached to ${stream}`)
  }
}
