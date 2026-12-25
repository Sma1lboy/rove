import { screenRows } from "@sma1lboy/rove-core/engine/screen/screen-rows.ts"
import type { ScreenRow } from "@sma1lboy/rove-core/types/screen-chat.ts"
import type { Terminal } from "@xterm/xterm"
import type { BridgeClient } from "../../bridge.ts"
import { requireChunk } from "../../lib/chunk-load.ts"
import { holdStream } from "../../terminal/stream/stream-hold.ts"
import { streamKey } from "../../terminal/term-contract.ts"
import {
  type AttachReply,
  bindTermStreamEvents,
  createAcks,
  decode,
  streamPayload,
  withReset,
} from "../../terminal/term-wire.ts"

export interface WatchedScreen {
  read(): Promise<ScreenRow[]>
  onWrite(cb: () => void): { dispose(): void }
  dispose(): void
}

async function blankScreen(): Promise<Terminal> {
  const [{ Terminal }, { Unicode11Addon }] = await requireChunk(
    Promise.all([import("@xterm/xterm"), import("@xterm/addon-unicode11")]),
  )
  const term = new Terminal({ allowProposedApi: true, scrollback: 0 })
  term.loadAddon(new Unicode11Addon())
  term.unicode.activeVersion = "11"
  return term
}

function sizeOf(raw: unknown): { cols: number; rows: number } | null {
  const { cols, rows } = (raw ?? {}) as { cols?: unknown; rows?: unknown }
  return typeof cols === "number" && typeof rows === "number" && cols > 0 && rows > 0 ? { cols, rows } : null
}

export function watchScreen(client: BridgeClient, taskId: string, tabId: string): WatchedScreen {
  const stream = streamKey(taskId, tabId)
  const hold = holdStream(client, stream)
  const heard = new Set<() => void>()
  let screen: Promise<Terminal> | null = null
  let term: Terminal | null = null
  let live = false
  let drawn = false
  let turn = 0
  let queued: (() => void)[] = []

  const acks = createAcks((chars) => void client.request("term.ack", { stream, chars }).catch(() => {}))
  const later = (run: () => void) => {
    if (live) run()
    else queued.push(run)
  }
  const write = (bytes: Uint8Array, chars: number) =>
    term?.write(bytes, () => {
      if (chars > 0) acks.parsed(chars)
      drawn = true
      for (const cb of heard) cb()
    })
  const resize = (size: { cols: number; rows: number } | null) => {
    if (size) term?.resize(size.cols, size.rows)
  }
  const stop = () => {
    turn++
    live = false
    queued = []
    hold.release()
  }
  const start = async () => {
    if (document.visibilityState === "hidden") return
    const mine = ++turn
    live = false
    queued = []
    hold.hold()
    try {
      screen ??= blankScreen()
      const [res, ready] = await Promise.all([
        client.request<AttachReply>("term.attach", { taskId, tabId, acks: true }).then((reply) => {
          hold.markAttached()
          return reply
        }),
        screen,
      ])
      if (mine !== turn) return
      if (!res.alive) return stop()
      term = ready
      resize(sizeOf(res))
      write(withReset(decode(res.replay)), 0)
      live = true
      for (const run of queued) run()
      queued = []
    } catch {
      if (mine === turn) stop()
    }
  }

  const offs = [
    bindTermStreamEvents({
      client,
      expected: stream,
      onData: (bytes, chars) => later(() => write(bytes, chars)),
      onReset: (replay) => later(() => write(withReset(decode(replay)), replay.length)),
      onExit: stop,
    }),
    client.on("term.size", (raw) => {
      if (streamPayload(raw)?.stream === stream) later(() => resize(sizeOf(raw)))
    }),
    client.onOpen(() => void start()),
  ]
  const seen = () => (document.visibilityState === "hidden" ? stop() : void start())
  document.addEventListener("visibilitychange", seen)

  return {
    read: async () => {
      if (!term || !drawn) throw new Error("nothing on screen yet")
      return screenRows(term)
    },
    onWrite(cb) {
      heard.add(cb)
      return { dispose: () => void heard.delete(cb) }
    },
    dispose() {
      document.removeEventListener("visibilitychange", seen)
      for (const off of offs) off()
      stop()
      heard.clear()
      acks.dispose()
      void screen?.then((opened) => opened.dispose()).catch(() => {})
    },
  }
}
