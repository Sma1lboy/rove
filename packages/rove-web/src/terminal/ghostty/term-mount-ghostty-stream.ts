import type { GhosttyTerminal } from "../../ghostty/terminal.ts"
import { activeStream } from "../../ui.ts"
import { createKeysOut } from "../input/keys-out.ts"
import type { StreamHold } from "../stream/stream-hold.ts"
import { syncTermColors, termFontSize, termLook } from "../term-look.ts"
import {
  type AttachReply,
  bindTermStreamEvents,
  createAcks,
  decode,
  noticeForAttach,
  noticeForAttachError,
  requestTermAttach,
  streamPayload,
} from "../term-wire.ts"
import { engineFills } from "../xterm/term-fills.ts"
import type { MountOpts } from "../xterm/term-mount.ts"
import { createReplyGate } from "../xterm/term-replies.ts"
import type { createGhosttyCover } from "./term-ghostty-cover.ts"
import type { createReveal } from "./term-ghostty-reveal.ts"
import { repaintGhostty, withReset } from "./term-ghostty-runtime.ts"
import type { GhosttyScrollHandle } from "./term-ghostty-scroll.ts"

export interface EarlyGhosttyAttach {
  readonly cols: number
  readonly rows: number
  readonly request: Promise<AttachReply>
  readonly queued: Array<{ bytes: Uint8Array; chars: number }>
  stopListening(): void
}

export function startEarlyGhosttyAttach(
  o: MountOpts,
  expected: string,
  sized: () => boolean,
): EarlyGhosttyAttach | null {
  if (o.client.conn.get().state !== "open" || !sized()) return null
  const fontSize = termFontSize()
  const { lineHeight } = termLook()
  const cols = Math.max(20, Math.floor(o.el.clientWidth / Math.max(1, fontSize * 0.6)))
  const rows = Math.max(4, Math.floor(o.el.clientHeight / Math.max(1, fontSize * lineHeight)))
  const queued: Array<{ bytes: Uint8Array; chars: number }> = []
  let active = true
  const offData = o.client.on("term.data", (raw) => {
    if (!active) return
    const p = streamPayload(raw)
    if (p?.data && p.stream === expected) queued.push({ bytes: decode(p.data), chars: p.data.length })
  })
  const request = requestTermAttach(o.client, o, cols, rows)
  void request.catch(() => {})
  return {
    cols,
    rows,
    request,
    queued,
    stopListening() {
      if (!active) return
      active = false
      offData()
    },
  }
}

export interface GhosttyStreamDeps {
  readonly o: MountOpts
  readonly expected: string
  readonly gterm: GhosttyTerminal
  readonly cover: ReturnType<typeof createGhosttyCover>
  readonly ownership: StreamHold
  readonly reveal: ReturnType<typeof createReveal>
  readonly smooth: GhosttyScrollHandle
  readonly sized: () => boolean
  readonly isDisposed: () => boolean
  readonly onWrote: () => void
  readonly early?: EarlyGhosttyAttach | null
}

function fastNudgeRepaint(
  client: MountOpts["client"],
  owner: string,
  geometry: () => { cols: number; rows: number } | null,
): Promise<unknown> {
  const initial = geometry()
  if (!initial || initial.rows <= 2) return Promise.resolve()
  return client
    .request("term.resize", { stream: owner, cols: initial.cols, rows: initial.rows - 1 })
    .then(() => new Promise((ok) => window.setTimeout(ok, 16)))
    .then(() => {
      const current = geometry()
      return current
        ? client.request("term.resize", { stream: owner, cols: current.cols, rows: current.rows })
        : undefined
    })
}

function lowerCoverSoon(d: GhosttyStreamDeps): void {
  requestAnimationFrame(() => {
    if (!d.isDisposed()) d.cover.lower()
  })
}

function replayGhosttyBytes(
  d: GhosttyStreamDeps,
  fills: ReturnType<typeof engineFills>,
  replies: ReturnType<typeof createReplyGate>,
  replay: string,
  onReady: () => void,
): void {
  const { gterm, reveal, isDisposed, onWrote } = d
  replies.replay((parsed) => {
    const bytes = decode(replay)
    void gterm
      .writeAsync(withReset(fills.paint(bytes, true)))
      .then(() => {
        if (isDisposed()) return
        reveal.painted(true)
        onWrote()
        onReady()
        requestAnimationFrame(() => {
          if (!isDisposed()) repaintGhostty(gterm)
        })
      })
      .catch(() => {
        if (!isDisposed()) {
          reveal.painted(false)
          d.cover.lower()
        }
      })
    void gterm.whenEarlierWritesParsed().then(parsed, () => {})
  })
}

function finalizeAttachPaint(
  d: GhosttyStreamDeps,
  res: AttachReply,
  sizeMismatch: boolean,
  nudgeRepaint: (owner: string) => Promise<unknown>,
): void {
  if (res.alive) syncTermColors(d.o.client, res.stream)
  if (res.alive && sizeMismatch && d.gterm.geometry.rows > 2) {
    void nudgeRepaint(res.stream)
      .then(() => lowerCoverSoon(d))
      .catch(d.cover.lower)
  }
  const textarea = d.gterm.element.querySelector("textarea")
  if (res.alive && document.activeElement === textarea) activeStream.set(res.stream)
  d.o.setNotice(noticeForAttach(res))
}

export function createGhosttyStream(d: GhosttyStreamDeps) {
  const { o, expected, gterm, cover, ownership, reveal, smooth, sized, isDisposed, onWrote } = d
  const { client } = o
  const fills = engineFills(o.engineProtocol)
  let replayed = false
  let stream: string | null = null
  let alive = false
  let latestAttach = 0
  let early = d.early ?? null
  let held: Array<{ bytes: Uint8Array; chars: number }> | null = early ? early.queued : null

  const keys = createKeysOut({
    client,
    name: expected,
    getStream: () => (held ? null : stream),
    isAlive: () => alive,
    reattach: () => void attach(),
  })
  const replies = createReplyGate(keys.send)
  const acks = createAcks((chars) => {
    if (stream) void client.request("term.ack", { stream, chars }).catch(() => {})
  })
  const writeAcked = (bytes: Uint8Array, chars: number, parsed?: () => void) => {
    void gterm
      .writeAsync(fills.paint(bytes, !!parsed))
      .then(() => {
        if (isDisposed()) return
        acks.parsed(chars)
        onWrote()
      })
      .catch(() => {})
    if (parsed) void gterm.whenEarlierWritesParsed().then(parsed, () => {})
  }
  const nudgeRepaint = (owner: string) =>
    fastNudgeRepaint(client, owner, () => (stream === owner ? gterm.geometry : null))

  const offEvents = bindTermStreamEvents({
    client,
    expected,
    onData: (bytes, chars) => {
      if (held) held.push({ bytes, chars })
      else if (stream) writeAcked(bytes, chars)
    },
    onReset: (replay) => {
      if (!stream || held) return
      const owner = stream
      replies.replay((parsed) => writeAcked(withReset(decode(replay)), replay.length, parsed))
      if (alive) void nudgeRepaint(owner).catch(() => {})
    },
    onExit: (code) => {
      alive = false
      keys.clear()
      o.setNotice({ kind: "exited", code })
      o.onExit(code)
    },
  })
  early?.stopListening()

  const attach = async (): Promise<void> => {
    const pre = early
    early = null
    const thisAttach = ++latestAttach
    const queue = pre?.queued ?? []
    held = queue
    stream = null
    ownership.hold()
    try {
      if (sized()) gterm.fit()
      const { cols, rows } = gterm.geometry
      const res = pre ? await pre.request : await requestTermAttach(client, o, cols, rows)
      ownership.markAttached()
      if (isDisposed() || thisAttach !== latestAttach) return
      smooth.reset()
      if (replayed && !cover.raised) cover.raise(cover.snapshot())
      replayed = true
      if (sized()) gterm.fit()
      const current = gterm.geometry
      const requestedCols = pre ? pre.cols : cols
      const requestedRows = pre ? pre.rows : rows
      const sizeMismatch =
        (res.cols !== undefined && res.cols !== current.cols) ||
        (res.rows !== undefined && res.rows !== current.rows) ||
        requestedCols !== current.cols ||
        requestedRows !== current.rows
      replayGhosttyBytes(d, fills, replies, res.replay, () => {
        if (!res.alive || !sizeMismatch || current.rows <= 2) lowerCoverSoon(d)
      })
      for (const h of queue) writeAcked(h.bytes, h.chars)
      stream = res.stream
      alive = res.alive
      finalizeAttachPaint(d, res, sizeMismatch, nudgeRepaint)
    } catch (err) {
      if (isDisposed() || thisAttach !== latestAttach) return
      ownership.lapse()
      const notice = noticeForAttachError(err)
      if (notice) o.setNotice(notice)
    } finally {
      if (thisAttach === latestAttach) {
        held = null
        if (stream) keys.flush()
        else {
          cover.lower()
          reveal.painted(false)
        }
      }
    }
  }

  return {
    getStream: () => stream,
    isAlive: () => alive,
    replies,
    attach,
    setEngine(protocol: string | undefined) {
      if (fills.follow(protocol) && stream) void attach()
    },
    lapse: ownership.lapse,
    noteRendered: () => {},
    dispose() {
      early?.stopListening()
      early = null
      offEvents()
      acks.dispose()
      keys.clear()
      if (stream && activeStream.get() === stream) activeStream.set(null)
    },
  }
}
