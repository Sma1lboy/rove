import { nudgeReplay, replayFrame } from "../../ghostty/replay.ts"
import type { GhosttyTerminal } from "../../ghostty/terminal.ts"
import { activeStream } from "../../ui.ts"
import { syncTermColors } from "../term-look.ts"
import {
  type AttachReply,
  bindTermStreamEvents,
  createAcks,
  decode,
  noticeForAttach,
  noticeForAttachError,
  requestTermAttach,
} from "../term-wire.ts"
import { terminalFills } from "../xterm/term-fills.ts"
import type { MountOpts } from "../xterm/term-mount.ts"
import { createReplyGate } from "../xterm/term-replies.ts"
import type { createGhosttyCover } from "./term-ghostty-cover.ts"
import type { createReveal } from "./term-ghostty-reveal.ts"
import { type claimGhosttyStream, repaintGhostty, withReset } from "./term-ghostty-runtime.ts"
import type { GhosttyScrollHandle } from "./term-ghostty-scroll.ts"

export interface GhosttyStreamDeps {
  readonly o: MountOpts
  readonly expected: string
  readonly gterm: GhosttyTerminal
  readonly cover: ReturnType<typeof createGhosttyCover>
  readonly ownership: ReturnType<typeof claimGhosttyStream>
  readonly reveal: ReturnType<typeof createReveal>
  readonly smooth: GhosttyScrollHandle
  readonly sized: () => boolean
  readonly isDisposed: () => boolean
  readonly onWrote: () => void
}

function replayGhosttyBytes(
  d: GhosttyStreamDeps,
  paintFills: ReturnType<typeof terminalFills>,
  replies: ReturnType<typeof createReplyGate>,
  replay: string,
  frame: ReturnType<typeof replayFrame> | undefined,
): void {
  const { gterm, reveal, isDisposed, onWrote } = d
  replies.replay((parsed) => {
    const bytes = decode(replay)
    void gterm
      .writeAsync(withReset(paintFills(bytes, true)))
      .then(() => {
        if (isDisposed()) return
        if (frame) frame.parsed()
        else reveal.painted(true)
        onWrote()
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            if (!isDisposed()) repaintGhostty(gterm)
          }),
        )
      })
      .catch(() => {
        if (!isDisposed()) reveal.painted(false)
      })
    void gterm.whenEarlierWritesParsed().then(parsed, () => {})
  })
}

function finalizeAttachPaint(
  d: GhosttyStreamDeps,
  res: AttachReply,
  frame: ReturnType<typeof replayFrame> | undefined,
  nudgeRepaint: (owner: string) => Promise<unknown>,
): void {
  if (res.alive) syncTermColors(d.o.client, res.stream)
  if (res.alive && d.gterm.geometry.rows > 2) {
    void nudgeRepaint(res.stream)
      .then(() => {
        frame?.resized()
        window.setTimeout(d.cover.lower, 250)
      })
      .catch(d.cover.lower)
  } else d.cover.lower()
  const textarea = d.gterm.element.querySelector("textarea")
  if (res.alive && document.activeElement === textarea) activeStream.set(res.stream)
  d.o.setNotice(noticeForAttach(res))
}

export function createGhosttyStream(d: GhosttyStreamDeps) {
  const { o, expected, gterm, cover, ownership, reveal, smooth, sized, isDisposed, onWrote } = d
  const { client } = o
  const paintFills = terminalFills(o.engineProtocol)
  let replayed = false
  let stream: string | null = null
  let alive = false
  let held: Array<{ bytes: Uint8Array; chars: number }> | null = null
  let firstFrame: ReturnType<typeof replayFrame> | undefined

  const replies = createReplyGate((data) => {
    if (stream && alive) void client.request("term.input", { stream, data }).catch(() => {})
  })
  const acks = createAcks((chars) => {
    if (stream) void client.request("term.ack", { stream, chars }).catch(() => {})
  })
  const writeAcked = (bytes: Uint8Array, chars: number, parsed?: () => void) => {
    void gterm
      .writeAsync(paintFills(bytes, !!parsed))
      .then(() => {
        if (isDisposed()) return
        acks.parsed(chars)
        onWrote()
      })
      .catch(() => {})
    if (parsed) void gterm.whenEarlierWritesParsed().then(parsed, () => {})
  }
  const nudgeRepaint = (owner: string) => nudgeReplay(client, owner, () => (stream === owner ? gterm.geometry : null))

  const offEvents = bindTermStreamEvents({
    client,
    expected,
    onData: (bytes, chars) => {
      if (held) held.push({ bytes, chars })
      else if (stream) {
        firstFrame?.live()
        writeAcked(bytes, chars)
      }
    },
    onReset: (replay) => {
      if (!stream || held) return
      const owner = stream
      replies.replay((parsed) => writeAcked(withReset(decode(replay)), replay.length, parsed))
      if (alive) void nudgeRepaint(owner).catch(() => {})
    },
    onExit: (code) => {
      alive = false
      o.setNotice({ kind: "exited", code })
      o.onExit(code)
    },
  })

  const attach = async (): Promise<void> => {
    firstFrame?.dispose()
    firstFrame = undefined
    held = []
    stream = null
    try {
      if (sized()) gterm.fit()
      const { cols, rows } = gterm.geometry
      const res = await requestTermAttach(client, o, cols, rows)
      ownership.markAttached()
      if (isDisposed()) return
      smooth.reset()
      if (replayed && !cover.raised) cover.raise(cover.snapshot())
      replayed = true
      if (sized()) gterm.fit()
      const frame =
        !reveal.done && res.alive && res.replay && gterm.geometry.rows > 2
          ? replayFrame(() => reveal.painted(true))
          : undefined
      firstFrame = frame
      replayGhosttyBytes(d, paintFills, replies, res.replay, frame)
      for (const h of held) writeAcked(h.bytes, h.chars)
      stream = res.stream
      alive = res.alive
      finalizeAttachPaint(d, res, frame, nudgeRepaint)
    } catch (err) {
      if (isDisposed()) return
      const notice = noticeForAttachError(err)
      if (notice) o.setNotice(notice)
    } finally {
      held = null
      if (!stream) {
        cover.lower()
        reveal.painted(false)
      }
    }
  }

  return {
    getStream: () => stream,
    isAlive: () => alive,
    replies,
    attach,
    noteRendered: () => firstFrame?.rendered(),
    dispose() {
      firstFrame?.dispose()
      offEvents()
      acks.dispose()
      if (stream && activeStream.get() === stream) activeStream.set(null)
    },
  }
}
