import { BridgeRequestError, type ConnState, type ConnView, type Hello } from "./bridge/contract.ts"
import type { Pending, Unsent } from "./bridge/pending.ts"
import { plainError } from "./bridge/plain-error.ts"
import { COALESCED_OPS, READ_OPS } from "./bridge/read-ops.ts"
import { CutShort, asksFor } from "./files/cut-short.ts"
import { t } from "./i18n/index.ts"
import { markPerf, perfNow, recordPerf } from "./lib/perf-marks.ts"
import { machineErrorText } from "./machines/machine-error.ts"
import { forgetToken } from "./relay/auth.ts"
import type { ReadyLine } from "./relay/direct/ready-line.ts"
import { helloArgs } from "./relay/direct/ready-line.ts"
import { openBridgeSocket, relayed } from "./relay/relay-transport.ts"
import { dropSilentTunnel, watchTunnel } from "./relay/silent-tunnel.ts"
import { type Store, createStore } from "./store.ts"
import { dropSend, logged, onceKey, recordSend } from "./unsent/log.ts"

export { BridgeRequestError, type ConnState, type ConnView, type Hello }

const OLD_FILE_GONE = /(?:ENOENT|Cannot find module)\b.*[\\/]rove[\\/]dist[\\/]cli[\\/][^\\/]+\.js/

const ANSWER_TEXT: Readonly<Record<string, string>> = {
  ANSWER_TOO_LARGE: "connect.answerTooLarge",
  ANSWER_WAITS: "connect.answerWaits",
  WORKTREE_GONE: "connect.folderGone",
}

const DEDUPED_MS = 10 * 60_000
const BACKOFF_MS = [500, 1000, 2000, 4000, 8000, 15000]
const SEND_ACK_MS = 2000
const PROBE_MS = 8000
const LISTEN_MS = 5000
const QUIET_BEFORE_PROBE_MS = 30_000
const QUIET_BEFORE_REQUEST_PROBE_MS = 5000
const WAKE_PROBE_GAP_MS = 3000
const CONNECT_DEADLINE_MS = 10_000
const READ_ANSWER_MS = 60_000
const SEND_ON_RECONNECT = new Set([
  "task.spawn",
  "task.create",
  "task.openScratch",
  "tab.send",
  "bots.groupSend",
  "attachment.put",
  "attachment.part",
])
const SLOW_UPLINK_BYTES_PER_MS = 32
const PIECE = /^~(\d+) (\d+) (\d+) /
const BIG_ANSWER_CHARS = 1024 * 1024
const NOISY_RPC_OPS = new Set(["term.ack", "term.input"])

const ONE_SHOT = /^(?:panel|prompt|notice|engine\.event|voice\..+)$/
const ONE_SHOTS_KEPT = 50

export class BridgeClient {
  readonly replaced: Store<boolean> = createStore(false)
  readonly misunderstood: Store<number> = createStore(0)
  readonly conn: Store<ConnView> = createStore<ConnView>({ state: "connecting", hello: null, failures: 0 })
  private ws: WebSocket | null = null
  private nextId = 1
  private firstOpenMarked = false
  private readonly pending = new Map<number, Pending>()
  private readonly listeners = new Map<string, Set<(data: unknown) => void>>()
  private readonly openHooks = new Set<() => void>()
  private readonly inflight = new Map<string, Promise<unknown>>()
  private oneShots: readonly string[] = []
  private queued: Array<{ readonly send: () => void; readonly reject: (err: Error) => void; readonly keep: boolean }> =
    []
  private retryTimer: number | null = null
  private deadline: number | null = null
  private listening: number | null = null
  private wakeCheck: number | null = null
  private leftSinceProbe = false
  private heardAt = 0
  private probedAt = 0
  private readonly unsent = new Map<string, Unsent>()
  private readonly tried = new Map<string, number>()
  private readonly cutShort = new CutShort()

  constructor(
    private readonly url: string,
    private readonly token: string,
  ) {}

  start(): void {
    if (relayed) watchTunnel()
    this.connect()
    const wake = () => this.wake()
    document.addEventListener("visibilitychange", wake)
    window.addEventListener("online", wake)
    window.addEventListener("pageshow", wake)
    document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && this.postUnsent())
    window.addEventListener("pagehide", () => this.postUnsent())
  }

  private postUnsent(only?: Unsent): void {
    if (relayed) return
    for (const u of this.unsent.values()) {
      if (u.posted || (only && only !== u)) continue
      u.posted = true
      this.triedNow(String(u.args.once))
      fetch("/send", {
        method: "POST",
        keepalive: true,
        headers: {
          "Content-Type": "application/json",
          ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
        },
        body: JSON.stringify(u.args),
      })
        .then(
          (res) =>
            res.json() as Promise<{
              ok?: boolean
              result?: unknown
              error?: Record<string, unknown> & { code: string; message: string }
            }>,
        )
        .then(
          (reply) =>
            reply.ok
              ? u.resolve(reply.result)
              : u.reject(this.refusal(reply.error?.code ?? "INTERNAL", reply.error?.message ?? "", reply.error)),
          () => {
            u.posted = false
          },
        )
    }
  }

  private refusal(code: string, message: string, detail?: Readonly<Record<string, unknown>>): BridgeRequestError {
    if (code === "UNKNOWN_OP" || code === "BAD_ARGS") this.misunderstood.set(this.misunderstood.get() + 1)
    if (typeof detail?.machine === "string" || !OLD_FILE_GONE.test(message))
      return new BridgeRequestError(code, message, detail)
    this.replaced.set(true)
    return new BridgeRequestError("ROVE_UPDATED", t("connect.updated"), detail)
  }

  private triedNow(once: string): void {
    if (!this.tried.has(once)) this.tried.set(once, Date.now())
  }

  private quietFor(): number {
    return Date.now() - this.heardAt
  }

  private wake(): void {
    if (document.visibilityState !== "visible") {
      this.leftSinceProbe = true
      return
    }
    const gapOver = Date.now() - this.probedAt >= WAKE_PROBE_GAP_MS
    if (this.retryTimer !== null || (gapOver && this.deadline === null)) this.checkNow()
    else if (this.leftSinceProbe && this.wakeCheck === null)
      this.wakeCheck = window.setTimeout(() => {
        this.wakeCheck = null
        this.wake()
      }, WAKE_PROBE_GAP_MS)
  }

  private checkNow(): void {
    if (this.retryTimer !== null) {
      this.retryNow()
      return
    }
    const ws = this.ws
    if (!ws || this.conn.get().state !== "open" || this.deadline !== null) return
    this.probedAt = Date.now()
    this.leftSinceProbe = false
    this.armProbe(ws)
    this.request("hello").then(
      () => this.clearDeadline(),
      (e) => {
        if (e instanceof BridgeRequestError && e.code !== "NOT_CONNECTED") this.clearDeadline()
      },
    )
  }

  private listen(): void {
    if (this.listening !== null) window.clearTimeout(this.listening)
    this.listening = window.setTimeout(() => {
      if (document.visibilityState === "visible" && this.quietFor() >= QUIET_BEFORE_PROBE_MS) this.checkNow()
      this.listen()
    }, LISTEN_MS)
  }

  private armProbe(ws: WebSocket): void {
    let ahead = 0
    for (const p of this.pending.values()) ahead += p.bytes
    this.armDeadline(ws, PROBE_MS + ahead / SLOW_UPLINK_BYTES_PER_MS)
  }

  private armDeadline(ws: WebSocket, ms: number): void {
    this.clearDeadline()
    this.deadline = window.setTimeout(() => {
      if (relayed) dropSilentTunnel()
      this.lost(ws)
    }, ms)
  }

  private clearDeadline(): void {
    if (this.deadline !== null) window.clearTimeout(this.deadline)
    this.deadline = null
  }

  onOpen(hook: () => void): () => void {
    this.openHooks.add(hook)
    if (this.conn.get().state === "open") hook()
    return () => this.openHooks.delete(hook)
  }

  on(event: string, handler: (data: unknown) => void): () => void {
    let set = this.listeners.get(event)
    if (!set) {
      set = new Set()
      this.listeners.set(event, set)
    }
    set.add(handler)
    return () => set.delete(handler)
  }

  sentBefore(once: string, at: number): void {
    this.tried.set(once, at)
  }

  holds: (op: string, args: Readonly<Record<string, unknown>>) => Promise<Readonly<Record<string, unknown>>> | null =
    () => null

  request<T>(op: string, args: Record<string, unknown> = {}, onProgress?: (line: string) => void): Promise<T> {
    const held = this.holds(op, args)
    return held ? held.then((now) => this.send<T>(op, now, onProgress)) : this.send<T>(op, args, onProgress)
  }

  private send<T>(op: string, args: Record<string, unknown>, onProgress?: (line: string) => void): Promise<T> {
    if (!onProgress && COALESCED_OPS.has(op)) {
      const key = `${op}:${JSON.stringify(args)}`
      const existing = this.inflight.get(key)
      if (existing) return existing as Promise<T>
      const pending = this.write<T>(op, args).finally(() => {
        if (this.inflight.get(key) === pending) this.inflight.delete(key)
      })
      this.inflight.set(key, pending)
      return pending
    }
    if (op !== "tab.send" && op !== "bots.groupSend") return this.write<T>(op, args, onProgress)
    const once = typeof args.once === "string" ? args.once : onceKey()
    const sent = { ...args, once }
    if (!logged(once)) recordSend({ once, at: Date.now(), op, args })
    if (op === "bots.groupSend")
      return this.write<T>(op, sent).finally(() => {
        this.tried.delete(once)
        dropSend(once)
      })
    return new Promise<T>((resolve, reject) => {
      const settle =
        <V>(done: (v: V) => void) =>
        (v: V) => {
          if (!this.unsent.delete(once)) return
          window.clearTimeout(timer)
          this.tried.delete(once)
          dropSend(once)
          done(v)
        }
      const u: Unsent = {
        args: sent,
        resolve: settle(resolve as (v: unknown) => void),
        reject: settle(reject),
        posted: false,
      }
      const timer = window.setTimeout(() => {
        this.postUnsent(u)
        this.checkNow()
      }, SEND_ACK_MS)
      this.unsent.set(once, u)
      this.write<T>(op, sent, onProgress).then(u.resolve, u.reject)
      if (document.visibilityState === "hidden") this.postUnsent()
    })
  }

  private write<T>(op: string, args: Record<string, unknown>, onProgress?: (line: string) => void): Promise<T> {
    const once = typeof args.once === "string" ? args.once : null
    if (op === "tab.send" && once !== null && !this.unsent.has(once)) return new Promise<T>(() => {})
    const tried = once === null ? undefined : this.tried.get(once)
    if (tried !== undefined && Date.now() - tried > DEDUPED_MS)
      return Promise.reject(new BridgeRequestError("UNCONFIRMED", t("connect.unconfirmed")))
    const asks = asksFor(op, args)
    this.cutShort.asked(asks)
    const ws = this.ws
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      const keep = SEND_ON_RECONNECT.has(op)
      if (keep || this.conn.get().state === "connecting") {
        return new Promise<T>((resolve, reject) => {
          this.queued.push({ send: () => this.write<T>(op, args, onProgress).then(resolve, reject), reject, keep })
        })
      }
      return Promise.reject(new BridgeRequestError("NOT_CONNECTED", t("connect.notConnected")))
    }
    if (this.cutShort.often(asks)) return Promise.reject(new BridgeRequestError("CUT_SHORT", t("connect.cutShort")))
    const id = this.nextId++
    const sent = new Promise<T>((resolve, reject) => {
      const read = !onProgress && READ_OPS.has(op)
      const again =
        once === null && !read
          ? undefined
          : () =>
              this.queued.push({
                send: () => this.write<T>(op, args, onProgress).then(resolve, reject),
                reject,
                keep: once !== null,
              })
      const late = read
        ? window.setTimeout(() => {
            if (this.pending.delete(id)) reject(new BridgeRequestError("NO_ANSWER", t("connect.noAnswer")))
          }, READ_ANSWER_MS)
        : undefined
      this.pending.set(id, {
        op,
        asks,
        startedAt: perfNow(),
        resolve: (v) => {
          window.clearTimeout(late)
          resolve(v as T)
        },
        reject: (err) => {
          window.clearTimeout(late)
          reject(err)
        },
        late,
        progress: onProgress,
        bytes: asks.key.length,
        pieces: [],
        arrived: 0,
        big: false,
        ...(again ? { again } : {}),
      })
      if (once !== null && (op === "tab.send" || op === "bots.groupSend")) this.triedNow(once)
      ws.send(JSON.stringify({ id, op, args }))
    })
    if (this.quietFor() >= QUIET_BEFORE_REQUEST_PROBE_MS) this.checkNow()
    return sent
  }

  private connect(): void {
    this.retryTimer = null
    const ws = openBridgeSocket(this.url, this.token ? ["rove.v1", `rove.bearer.${this.token}`] : ["rove.v1"])
    this.ws = ws
    this.armDeadline(ws, CONNECT_DEADLINE_MS)
    this.hear(ws)
    ws.onopen = () => {
      this.request<Hello>("hello", helloArgs()).then(
        (hello) => this.opened({ state: "open", hello, failures: 0 }),
        () => this.lost(ws),
      )
    }
  }

  private hear(ws: WebSocket): void {
    ws.onmessage = (ev) => this.receive(String(ev.data))
    ws.onclose = (ev) => this.lost(ws, ev?.code)
  }

  private opened(conn: ConnView): void {
    this.clearDeadline()
    this.replaced.set(false)
    this.conn.set(conn)
    if (!this.firstOpenMarked) {
      this.firstOpenMarked = true
      markPerf("boot:ws-open")
    }
    this.heardAt = Date.now()
    this.listen()
    for (const hook of this.openHooks) hook()
    const queued = this.queued
    this.queued = []
    for (const q of queued) q.send()
  }

  moveTo(line: ReadyLine): boolean {
    const old = this.ws
    const busy = this.pending.size + this.queued.length + this.unsent.size > 0
    if (!old || busy || this.conn.get().state !== "open" || line.ws.readyState !== WebSocket.OPEN) return false
    old.onopen = old.onclose = old.onmessage = null
    this.ws = line.ws
    this.hear(line.ws)
    old.close()
    const heard = new Set(this.oneShots)
    for (const raw of line.early) if (!heard.has(raw)) this.receive(raw)
    this.opened({ state: "open", hello: line.hello, failures: 0, ...(line.direct ? { direct: true } : {}) })
    return true
  }

  protected answered(_op: string, _id: number): void {}

  private lost(ws: WebSocket, code?: number): void {
    if (this.ws !== ws) return
    this.ws = null
    this.clearDeadline()
    if (this.listening !== null) window.clearTimeout(this.listening)
    this.listening = null
    ws.onopen = null
    ws.onclose = null
    ws.onmessage = null
    ws.close()
    this.cutShort.lost(this.pending.values())
    const cut = [...this.pending.values()]
    this.pending.clear()
    for (const p of cut) {
      window.clearTimeout(p.late)
      if (code === 4401 || !p.again)
        p.reject(new BridgeRequestError("NOT_CONNECTED", t("connect.lostMidway"), { sent: true }))
    }
    this.inflight.clear()
    if (code === 4401) {
      void forgetToken()
      for (const q of this.queued) q.reject(new BridgeRequestError("NOT_CONNECTED", "signed out"))
      this.queued = []
      this.conn.set({ state: "retrying", hello: null, failures: 2 })
      return
    }
    for (const q of this.queued)
      if (!q.keep) q.reject(new BridgeRequestError("NOT_CONNECTED", t("connect.notConnected")))
    this.queued = this.queued.filter((q) => q.keep)
    for (const p of cut) p.again?.()
    const { failures: before, direct } = this.conn.get()
    const failures = before + 1
    this.conn.set({ state: "retrying", hello: this.conn.get().hello, failures })
    const delay = direct ? 0 : BACKOFF_MS[Math.min(failures - 1, BACKOFF_MS.length - 1)]
    this.retryTimer = window.setTimeout(() => this.connect(), delay)
  }

  private receive(raw: string): void {
    this.heardAt = Date.now()
    if (raw.startsWith("~")) this.takePiece(raw)
    else this.take(raw)
    if (this.ws && this.deadline !== null && this.conn.get().state === "open") this.armProbe(this.ws)
  }

  private takePiece(raw: string): void {
    const [head = "", id, at, total] = PIECE.exec(raw) ?? []
    const waits = this.pending.get(Number(id))
    if (!waits) return
    if (Number(at) !== waits.arrived) {
      if (this.ws) this.lost(this.ws)
      return
    }
    waits.big = Number(total) >= BIG_ANSWER_CHARS
    waits.pieces.push(raw.slice(head.length))
    waits.arrived += raw.length - head.length
    if (waits.arrived === Number(total)) this.take(waits.pieces.join(""))
  }

  private take(raw: string): void {
    let frame: unknown
    try {
      frame = JSON.parse(raw)
    } catch {
      return
    }
    if (!frame || typeof frame !== "object") return
    if ("event" in frame && typeof frame.event === "string") {
      const data = "data" in frame ? frame.data : undefined
      if (frame.event === "op.progress") {
        const p = data as { id?: unknown; line?: unknown } | undefined
        if (typeof p?.id === "number" && typeof p.line === "string") this.pending.get(p.id)?.progress?.(p.line)
        return
      }
      if (ONE_SHOT.test(frame.event)) this.oneShots = [...this.oneShots, raw].slice(-ONE_SHOTS_KEPT)
      for (const handler of this.listeners.get(frame.event) ?? []) handler(data)
      return
    }
    if (!("id" in frame) || typeof frame.id !== "number") return
    const pending = this.pending.get(frame.id)
    if (!pending) return
    this.pending.delete(frame.id)
    const ok = "ok" in frame && frame.ok === true
    if (ok) this.cutShort.answered(pending.asks)
    if (!NOISY_RPC_OPS.has(pending.op)) {
      recordPerf(`rpc:${pending.op}`, perfNow() - pending.startedAt, { source: ok ? "ok" : "error" })
    }
    if (ok) {
      this.answered(pending.op, frame.id)
      pending.resolve("result" in frame ? frame.result : undefined)
      return
    }
    const error = "error" in frame && frame.error && typeof frame.error === "object" ? frame.error : {}
    const code = "code" in error && typeof error.code === "string" ? error.code : "INTERNAL"
    const message = "message" in error && typeof error.message === "string" ? error.message : code
    const detail = error as Readonly<Record<string, unknown>>
    const said = ANSWER_TEXT[code]
    pending.reject(
      this.refusal(code, said ? t(said) : (machineErrorText(code, detail.machine) ?? plainError(message)), detail),
    )
  }

  retryNow(): void {
    if (this.retryTimer === null) return
    window.clearTimeout(this.retryTimer)
    this.connect()
  }
}

export function bridgeUrl(): string {
  const scheme = window.location.protocol === "https:" ? "wss:" : "ws:"
  return `${scheme}//${window.location.host}/ws`
}
