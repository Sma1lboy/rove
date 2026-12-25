import { SerializeAddon } from "@xterm/addon-serialize"
import { Unicode11Addon } from "@xterm/addon-unicode11"
import { Terminal } from "@xterm/xterm"
import "@xterm/xterm/css/xterm.css"
import type { BridgeClient } from "../../bridge.ts"
import { terminalFontFamily, terminalTheme } from "../../settings/prefs-theme.ts"
import { prefsStore } from "../../settings/prefs.ts"
import { activeStream, layoutMoving } from "../../ui.ts"
import { attachDictationGuard } from "../composer/term-dictation.ts"
import { createTyping } from "../composer/term-typing.ts"
import { createKeysOut } from "../input/keys-out.ts"
import { type Notice, type TermHandle, streamKey } from "../term-contract.ts"
import { termScrollbackRows } from "../term-engine.ts"
import { ctrlChord } from "../term-keys.ts"
import { FONT_FAMILY, XTERM_THEME, followFontSize, syncTermColors, termFontSize, termLook } from "../term-look.ts"
import {
  type AttachReply,
  bindTermStreamEvents,
  createAcks,
  createResizeSender,
  decode,
  noticeForAttach,
  noticeForAttachError,
  requestTermAttach,
  withReset,
} from "../term-wire.ts"
import { attachCopy } from "./term-copy.ts"
import { createCover } from "./term-cover.ts"
import { terminalFills } from "./term-fills.ts"
import { OverlayFitAddon } from "./term-fit.ts"
import { reclaimTerminalSize } from "./term-focus.ts"
import { attachKittyImages } from "./term-images.ts"
import { linkProvider } from "./term-links.ts"
import { type XtermScrollController, bindXtermScroll } from "./term-mount-scroll.ts"
import { withExtendedAnsi } from "./term-palette.ts"
import { createReplyGate } from "./term-replies.ts"
import { linesFromBottom } from "./term-scroll.ts"
import { loadTerminalRenderer } from "./term-webgl.ts"

const SCROLLBAR_WIDTH = 8

export interface MountOpts {
  readonly engineProtocol?: string
  readonly client: BridgeClient
  readonly el: HTMLElement
  readonly taskId: string
  readonly tabId: string
  readonly leafId?: string
  readonly setNotice: (notice: Notice) => void
  readonly onScrolled: (lines: number) => void
  readonly onFocusChange: (focused: boolean) => void
  readonly onExit: (code: number | null) => void
  readonly copyText: (text: string) => Promise<boolean>
  readonly pasteImage: () => Promise<void>
  readonly focusOnMount: () => boolean
  readonly snapshot?: string
  readonly onPainted?: () => void
}

const attachments = new WeakMap<BridgeClient, Map<string, { owners: number; attached: boolean }>>()

function claimStreamOwnership(client: BridgeClient, expected: string) {
  let owned = attachments.get(client)
  if (!owned) {
    owned = new Map()
    attachments.set(client, owned)
  }
  const ownership = owned.get(expected) ?? { owners: 0, attached: false }
  ownership.owners++
  owned.set(expected, ownership)
  const detach = () => void client.request("term.detach", { stream: expected }).catch(() => {})
  return {
    markAttached() {
      const current = owned.get(expected)
      if (current) current.attached = true
      else detach()
    },
    release() {
      ownership.owners--
      if (ownership.owners === 0) {
        owned.delete(expected)
        if (ownership.attached) detach()
      }
    },
  }
}

function createPaintGate(term: Terminal, el: HTMLElement, onPainted: () => void): (drawn: boolean) => void {
  let paintedOnce = false
  let awaitingInk: { dispose(): void } | null = null
  const hasInk = () => {
    const buffer = term.buffer.active
    for (let row = 0; row < term.rows; row++)
      if (
        buffer
          .getLine(buffer.viewportY + row)
          ?.translateToString(true)
          .trim()
      )
        return true
    return false
  }
  const painted = (drawn: boolean) => {
    if (paintedOnce) return
    if (drawn && !hasInk()) {
      awaitingInk ??= term.onWriteParsed(() => painted(true))
      return
    }
    paintedOnce = true
    if (el.dataset) el.dataset.termPainted = "1"
    awaitingInk?.dispose()
    if (drawn) requestAnimationFrame(onPainted)
    else onPainted()
  }
  return painted
}

function openXterm(o: MountOpts) {
  if (o.el.dataset) o.el.dataset.termEngine = "xterm"
  const term = new Terminal({
    fontFamily: terminalFontFamily.get() ?? FONT_FAMILY,
    fontSize: termFontSize(),
    ...termLook(),
    theme: withExtendedAnsi(terminalTheme.get() ?? XTERM_THEME),
    scrollback: termScrollbackRows(),
    allowProposedApi: true,
    overviewRuler: { width: SCROLLBAR_WIDTH },
    scrollOnUserInput: false,
  })
  const fit = new OverlayFitAddon(term)
  term.loadAddon(fit)
  const serialize = new SerializeAddon()
  term.loadAddon(serialize)
  term.loadAddon(new Unicode11Addon())
  term.unicode.activeVersion = "11"
  const openLink = (uri: string) => void window.open(uri, "_blank", "noopener")
  term.options.linkHandler = { activate: (_e, uri) => openLink(uri) }
  term.registerLinkProvider(linkProvider(term, openLink))
  term.open(o.el)
  return { term, fit, serialize }
}

interface XtermStreamDeps {
  readonly o: MountOpts
  readonly expected: string
  readonly term: Terminal
  readonly images: ReturnType<typeof attachKittyImages>
  readonly cover: ReturnType<typeof createCover>
  readonly ownership: ReturnType<typeof claimStreamOwnership>
  readonly painted: (drawn: boolean) => void
  readonly getScroll: () => XtermScrollController
  readonly isDisposed: () => boolean
}

function nudgeXtermRepaint(
  client: BridgeClient,
  term: Terminal,
  owner: string,
  getStream: () => string | null,
): Promise<unknown> {
  if (term.rows <= 2) return Promise.resolve()
  const { cols, rows } = term
  return client
    .request("term.resize", { stream: owner, cols, rows: rows - 1 })
    .then(() => new Promise((ok) => window.setTimeout(ok, 16)))
    .then(() => (getStream() === owner ? client.request("term.resize", { stream: owner, cols, rows }) : undefined))
}

function createXtermStream(d: XtermStreamDeps) {
  const { o, expected, term, images, cover, ownership, painted } = d
  const { client } = o
  const paintFills = terminalFills(o.engineProtocol)
  let replayed = false
  let stream: string | null = null
  let alive = false
  let held: Array<{ bytes: Uint8Array; chars: number }> | null = null
  let latestAttach = 0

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
    images.push(bytes)
    term.write(paintFills(bytes, !!parsed), () => {
      parsed?.()
      acks.parsed(chars)
    })
  }
  const nudgeRepaint = (owner: string) => nudgeXtermRepaint(client, term, owner, () => stream)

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
      images.resetCursorImages()
      replies.replay((parsed) => writeAcked(withReset(decode(replay)), replay.length, parsed))
      if (alive) void nudgeRepaint(owner).catch(() => {})
    },
    onExit: (code) => {
      alive = false
      keys.clear()
      o.setNotice({ kind: "exited", code })
      images.resetCursorImages()
      o.onExit(code)
    },
  })

  const applyAttached = (res: AttachReply, queued: Array<{ bytes: Uint8Array; chars: number }>) => {
    const scroller = d.getScroll()
    scroller.resetSmooth()
    if (replayed && !cover.raised) cover.raise(cover.snapshot())
    replayed = true
    scroller.beginReplay()
    const sizeMismatch =
      (res.cols !== undefined && res.cols !== term.cols) || (res.rows !== undefined && res.rows !== term.rows)
    const lowerSoon = () => requestAnimationFrame(() => !d.isDisposed() && cover.lower())
    replies.replay((parsed) => {
      images.resetCursorImages()
      const bytes = decode(res.replay)
      images.push(bytes)
      term.write(withReset(paintFills(bytes, true)), () => {
        scroller.endReplay()
        parsed()
        painted(true)
        if (!res.alive || !sizeMismatch || term.rows <= 2) lowerSoon()
      })
    })
    for (const h of queued) writeAcked(h.bytes, h.chars)
    stream = res.stream
    alive = res.alive
    if (res.alive) syncTermColors(client, res.stream)
    if (res.alive && sizeMismatch && term.rows > 2) {
      void nudgeRepaint(res.stream).then(lowerSoon, cover.lower)
    }
    if (res.alive && document.activeElement === term.textarea) activeStream.set(res.stream)
    o.setNotice(noticeForAttach(res))
  }

  const attach = async (): Promise<void> => {
    const thisAttach = ++latestAttach
    const queue: Array<{ bytes: Uint8Array; chars: number }> = []
    held = queue
    stream = null
    try {
      const res = await requestTermAttach(client, o, term.cols, term.rows)
      ownership.markAttached()
      if (!d.isDisposed() && thisAttach === latestAttach) applyAttached(res, queue)
    } catch (err) {
      if (d.isDisposed() || thisAttach !== latestAttach) return
      const notice = noticeForAttachError(err)
      if (notice) o.setNotice(notice)
    } finally {
      if (thisAttach === latestAttach) {
        held = null
        if (stream) keys.flush()
        else {
          cover.lower()
          painted(false)
        }
      }
    }
  }

  return {
    getStream: () => stream,
    isAlive: () => alive,
    replies,
    attach,
    dispose() {
      offEvents()
      acks.dispose()
      keys.clear()
      if (stream && activeStream.get() === stream) activeStream.set(null)
    },
  }
}

function bindXtermAppearanceAndSize(d: {
  client: BridgeClient
  el: HTMLElement
  term: Terminal
  fit: OverlayFitAddon
  sized: () => boolean
  io: ReturnType<typeof createXtermStream>
  getScroll: () => XtermScrollController
  resizer: ReturnType<typeof createResizeSender>
}) {
  const { client, el, term, fit, sized, io, resizer } = d
  let attachWhenSized = false
  const offOpen = client.onOpen(() => {
    attachWhenSized = !sized()
    if (!attachWhenSized) void io.attach()
  })
  const claimSize = () => resizer.claim(term.cols, term.rows)
  const resize = term.onResize(({ cols, rows }) => resizer.schedule(cols, rows))
  function refit(): void {
    if (layoutMoving.get() !== null || !sized()) return
    const active = term.buffer?.active
    const atBottom = active ? linesFromBottom(active) === 0 : false
    fit.fit()
    const next = term.buffer?.active
    if (next) {
      if (atBottom && linesFromBottom(next) > 0) term.scrollToBottom()
      d.getScroll().reportScroll()
    }
    if (attachWhenSized) {
      attachWhenSized = false
      void io.attach()
    }
  }
  const offNarrow = followFontSize(term, refit)
  const observer = new ResizeObserver(refit)
  observer.observe(el)
  const screen = term.element?.querySelector(".xterm-screen")
  if (screen) observer.observe(screen)
  const offMoving = layoutMoving.subscribe(refit)
  const sizeOwner = reclaimTerminalSize(sized, refit, claimSize)
  const offScroll = prefsStore.subscribe(() => {
    const next = termScrollbackRows()
    if (term.options.scrollback !== next) term.options.scrollback = next
  })
  const paintHost = () => {
    el.style.backgroundColor = (terminalTheme.get() ?? XTERM_THEME).background ?? ""
  }
  paintHost()
  const offTheme = terminalTheme.subscribe(() => {
    term.options.theme = withExtendedAnsi(terminalTheme.get() ?? XTERM_THEME)
    paintHost()
    const s = io.getStream()
    if (s && io.isAlive()) syncTermColors(client, s)
  })
  return {
    refit,
    claimSize,
    reclaim: sizeOwner.reclaim,
    dispose() {
      observer.disconnect()
      offNarrow()
      offTheme()
      offScroll()
      offMoving()
      sizeOwner.dispose()
      resizer.dispose()
      resize.dispose()
      offOpen()
    },
  }
}

function bindXtermInputAndFocus(d: {
  o: MountOpts
  term: Terminal
  io: ReturnType<typeof createXtermStream>
  resizer: ReturnType<typeof createResizeSender>
  claimSize: () => void
}) {
  const { o, term, io, resizer, claimSize } = d
  let ctrlNext: (() => void) | null = null
  const input = term.onData((data) => {
    if (ctrlNext && data.length === 1) {
      const used = ctrlNext
      ctrlNext = null
      used()
      io.replies.forward(ctrlChord(data))
    } else io.replies.forward(data)
  })
  const typing = createTyping(term)
  const detachDictation = attachDictationGuard(term, (data) => io.replies.forward(data), typing.onKey)
  const keyed = typing.onKey(() => resizer.claimIfStale(term.cols, term.rows))
  const detachCopy = attachCopy(term, o.el, typing, o.copyText, o.pasteImage, io.replies.replaying)
  const textarea = term.textarea
  const focused = () => {
    activeStream.set(io.getStream())
    claimSize()
    o.onFocusChange(true)
  }
  const blurred = () => o.onFocusChange(false)
  textarea?.addEventListener("focus", focused)
  textarea?.addEventListener("blur", blurred)
  return {
    typing,
    armCtrl: (onUsed: (() => void) | null) => {
      ctrlNext = onUsed
    },
    dispose() {
      detachCopy()
      textarea?.removeEventListener("focus", focused)
      textarea?.removeEventListener("blur", blurred)
      input.dispose()
      detachDictation()
      keyed.dispose()
      typing.dispose()
    },
  }
}

export function mountTerminal(o: MountOpts): TermHandle {
  const { client, el, taskId, tabId } = o
  const { term, fit, serialize } = openXterm(o)
  let refitRef = () => {}
  const renderer = loadTerminalRenderer(term, () => refitRef())
  const images = attachKittyImages(term)
  fit.fit()
  const cover = createCover(term, el, serialize)
  if (o.snapshot) cover.raise(o.snapshot)
  if (o.focusOnMount()) term.focus()

  const expected = streamKey(taskId, tabId, o.leafId)
  const ownership = claimStreamOwnership(client, expected)
  let disposed = false
  const painted = createPaintGate(term, el, () => {
    if (!disposed) o.onPainted?.()
  })
  const io = createXtermStream({
    o,
    expected,
    term,
    images,
    cover,
    ownership,
    painted,
    getScroll: () => scroller,
    isDisposed: () => disposed,
  })
  const sized = () => el.clientWidth > 0 && el.clientHeight > 0
  const resizer = createResizeSender(client, io.getStream, io.isAlive)
  const layout = bindXtermAppearanceAndSize({ client, el, term, fit, sized, io, getScroll: () => scroller, resizer })
  refitRef = layout.refit
  const input = bindXtermInputAndFocus({ o, term, io, resizer, claimSize: layout.claimSize })
  const scroller = bindXtermScroll(term, el, term.textarea, input.typing, o.onScrolled)

  return {
    term,
    stream: expected,
    scrollLines: (lines) => scroller.userScroll(() => term.scrollLines(lines)),
    scrollToTop: () => scroller.userScroll(() => term.scrollToTop()),
    scrollToBottom: () => scroller.userScroll(() => term.scrollToBottom()),
    armCtrl: input.armCtrl,
    reattach: io.attach,
    snapshot: cover.snapshot,
    rest: renderer.suspend,
    wake() {
      renderer.resume()
      layout.reclaim()
    },
    dispose() {
      disposed = true
      cover.lower()
      scroller.dispose()
      layout.dispose()
      input.dispose()
      io.dispose()
      ownership.release()
      images.dispose()
      term.dispose()
      renderer.dispose()
    },
  }
}
