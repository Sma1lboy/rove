import { terminalFontFamily, terminalTheme } from "@web/settings/prefs-theme.ts"
import { createTyping } from "@web/terminal/composer/term-typing.ts"
import { createKeysOut } from "@web/terminal/input/keys-out.ts"
import { holdStream } from "@web/terminal/stream/stream-hold.ts"
import { type TermHandle, streamKey } from "@web/terminal/term-contract.ts"
import { termScrollbackRows } from "@web/terminal/term-engine.ts"
import { ctrlChord } from "@web/terminal/term-keys.ts"
import {
  FONT_FAMILY,
  XTERM_THEME,
  followFontSize,
  syncTermColors,
  termFontSize,
  termLook,
} from "@web/terminal/term-look.ts"
import {
  type AttachReply,
  createAcks,
  createResizeSender,
  decode,
  noticeForAttach,
  noticeForAttachError,
  requestTermAttach,
  resetPayload,
  streamPayload,
} from "@web/terminal/term-wire.ts"
import { engineFills } from "@web/terminal/xterm/term-fills.ts"
import { reclaimTerminalSize } from "@web/terminal/xterm/term-focus.ts"
import type { MountOpts } from "@web/terminal/xterm/term-mount.ts"
import { withExtendedAnsi } from "@web/terminal/xterm/term-palette.ts"
import { createReplyGate } from "@web/terminal/xterm/term-replies.ts"
import { activeStream } from "@web/ui.ts"

import { NativeTerm, type Sub } from "./native-term.ts"
import { screenRows } from "./screen-rows.ts"
export function mountTerminal(o: MountOpts): TermHandle {
  const { client, el } = o,
    name = streamKey(o.taskId, o.tabId, o.leafId)
  const colours = () => withExtendedAnsi(terminalTheme.get() ?? XTERM_THEME)
  if (el.dataset) el.dataset.termEngine = "native"
  const term = new NativeTerm(
      {
        fontFamily: terminalFontFamily.get() ?? FONT_FAMILY,
        fontSize: termFontSize(),
        ...termLook(),
        theme: colours(),
        scrollback: termScrollbackRows(),
      },
      o,
    ),
    x = term as any
  el.append(term.element)
  const own = holdStream(client, name),
    fills = engineFills(o.engineProtocol)
  let stream: string | null = null,
    alive = false,
    dead = false,
    held: string[] | null = null,
    turn = 0,
    painted = false,
    armed: (() => void) | null = null,
    back = 0
  const keys = createKeysOut({
    client,
    name,
    getStream: () => (held ? null : stream),
    isAlive: () => alive,
    reattach: () => void attach(),
  })
  const replies = createReplyGate(keys.send),
    acks = createAcks((chars) => {
      if (stream) void client.request("term.ack", { stream, chars }).catch(() => {})
    })
  const live = (b64: string) => term.write(fills.paint(decode(b64)), () => acks.parsed(b64.length))
  const RIS = new Uint8Array([27, 99])
  const replay = (b64: string, then: () => void) =>
    replies.replay((parsed) => {
      term.write(RIS)
      term.palette()
      term.write(fills.paint(decode(b64), true), () => {
        parsed()
        then()
      })
    })
  const nudge = async (s: string) => {
    const { cols, rows } = term
    if (rows <= 2) return
    await client.request("term.resize", { stream: s, cols, rows: rows - 1 })
    await new Promise((ok) => setTimeout(ok, 16))
    if (stream === s) await client.request("term.resize", { stream: s, cols, rows })
  }
  const paint = () => {
    if (painted || dead) return
    painted = true
    if (el.dataset) el.dataset.termPainted = "1"
    requestAnimationFrame(() => !dead && o.onPainted?.())
  }
  async function attach(): Promise<void> {
    if (!term.sized) return
    const mine = ++turn,
      queue: string[] = []
    held = queue
    stream = null
    own.hold()
    try {
      const res: AttachReply = await requestTermAttach(client, o, term.cols, term.rows)
      own.markAttached()
      if (dead || mine !== turn) return
      replay(res.replay, paint)
      for (const d of queue) live(d)
      stream = res.stream
      alive = res.alive
      if (alive) {
        syncTermColors(client, stream)
        if ((res.cols ?? term.cols) !== term.cols || (res.rows ?? term.rows) !== term.rows)
          void nudge(stream).catch(() => {})
        if (document.activeElement === term.textarea) activeStream.set(stream)
      }
      o.setNotice(noticeForAttach(res))
    } catch (e) {
      if (dead || mine !== turn) return
      own.lapse()
      const n = noticeForAttachError(e)
      if (n) o.setNotice(n)
    } finally {
      if (mine === turn) {
        held = null
        if (stream) keys.flush()
        else paint()
      }
    }
  }
  const resizer = createResizeSender(
      client,
      () => stream,
      () => alive,
    ),
    claim = () => resizer.claim(term.cols, term.rows),
    typing = createTyping(x)
  const mineOnly = (f: (p: any) => void, read: (d: unknown) => any) => (d: unknown) => {
    const p = read(d)
    if (p?.stream === name) f(p)
  }
  const offs: (() => void)[] = [
    client.on(
      "term.data",
      mineOnly((p) => {
        if (!p.data) return
        if (held) held.push(p.data)
        else if (stream) live(p.data)
      }, streamPayload),
    ),
    client.on(
      "term.reset",
      mineOnly((p) => {
        if (!stream || held) return
        replay(p.replay, () => acks.parsed(p.replay.length))
        if (alive) void nudge(stream).catch(() => {})
      }, resetPayload),
    ),
    client.on(
      "term.exit",
      mineOnly((p) => {
        alive = false
        keys.clear()
        o.setNotice({ kind: "exited", code: p.code ?? null })
        o.onExit(p.code ?? null)
      }, streamPayload),
    ),
    client.onOpen(() => void attach()),
    followFontSize(x, () => {}),
    terminalTheme.subscribe(() => {
      term.options.theme = colours()
      if (stream && alive) syncTermColors(client, stream)
    }),
  ]
  const subs: Sub[] = [
    term.onResize(({ cols, rows }) => {
      if (!stream && !held) void attach()
      else resizer.schedule(cols, rows)
    }),
    term.onData((d) => {
      if (armed && d.length === 1) {
        const used = armed
        armed = null
        used()
        replies.forward(ctrlChord(d))
      } else replies.forward(d)
    }),
    typing.onKey(() => resizer.claimIfStale(term.cols, term.rows)),
    term.scrolled.on((n) => {
      if (n !== back) o.onScrolled((back = n))
    }),
  ]
  const on = () => {
      activeStream.set(stream)
      claim()
      o.onFocusChange(true)
    },
    off = () => o.onFocusChange(false)
  term.textarea.addEventListener("focus", on)
  term.textarea.addEventListener("blur", off)
  const sizeOwner = reclaimTerminalSize(
    () => el.clientWidth > 0 && el.clientHeight > 0,
    () => {},
    claim,
  )
  if (o.focusOnMount()) term.focus()
  return {
    term: x,
    stream: name,
    screen: { read: async () => screenRows(await term.snapshot(), term.rows), onWrite: (f) => term.onWriteParsed(f) },
    scrollLines: (n) => term.scrollLines(n),
    scrollToTop: () => term.scrollToTop(),
    scrollToBottom: () => term.scrollToBottom(),
    armCtrl: (f) => {
      armed = f
    },
    reattach: attach,
    setEngine: (protocol) => {
      if (fills.follow(protocol) && stream) void attach()
    },
    snapshot: () => "",
    rest() {},
    wake: () => sizeOwner.reclaim(),
    dispose() {
      dead = true
      for (const f of offs) f()
      for (const s of subs) s.dispose()
      sizeOwner.dispose()
      resizer.dispose()
      typing.dispose()
      acks.dispose()
      keys.clear()
      if (stream && activeStream.get() === stream) activeStream.set(null)
      own.release()
      term.dispose()
    },
  }
}
export const mountGhosttyTerminal = async (o: MountOpts) => mountTerminal(o)
export const preloadGhosttyRuntime = () => {}
