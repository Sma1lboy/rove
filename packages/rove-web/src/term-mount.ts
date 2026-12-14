import { SerializeAddon } from "@xterm/addon-serialize"
import { Unicode11Addon } from "@xterm/addon-unicode11"
import { Terminal } from "@xterm/xterm"
import "@xterm/xterm/css/xterm.css"
import { type BridgeClient, BridgeRequestError } from "./bridge.ts"
import { terminalFontFamily, terminalTheme } from "./prefs-theme.ts"
import { prefsStore } from "./prefs.ts"
import { markScrolling } from "./scroll-reveal.ts"
import { type Notice, type TermHandle, streamKey } from "./term-contract.ts"
import { attachCopy } from "./term-copy.ts"
import { createCover } from "./term-cover.ts"
import { attachDictationGuard } from "./term-dictation.ts"
import { termScrollbackRows } from "./term-engine.ts"
import { terminalFills } from "./term-fills.ts"
import { OverlayFitAddon } from "./term-fit.ts"
import { reclaimTerminalSize } from "./term-focus.ts"
import { attachKittyImages } from "./term-images.ts"
import { ctrlChord } from "./term-keys.ts"
import { linkProvider } from "./term-links.ts"
import { FONT_FAMILY, XTERM_THEME, followFontSize, syncTermColors, termFontSize, termLook } from "./term-look.ts"
import { withExtendedAnsi } from "./term-palette.ts"
import { createReplyGate } from "./term-replies.ts"
import { linesFromBottom, viewportAfterWrite } from "./term-scroll.ts"
import { attachWheelScroll, createSmoothScroll } from "./term-smooth.ts"
import { attachTouchScroll } from "./term-touch.ts"
import { createTyping } from "./term-typing.ts"
import { loadTerminalRenderer } from "./term-webgl.ts"

const SCROLLBAR_WIDTH = 8
import { createAcks, decode, resetPayload, streamPayload } from "./term-wire.ts"
import { activeStream, layoutMoving } from "./ui.ts"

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
  readonly focusOnMount: boolean
  readonly snapshot?: string
  readonly onPainted?: () => void
}

const attachments = new WeakMap<BridgeClient, Map<string, { owners: number; attached: boolean }>>()

const RIS = new Uint8Array([0x1b, 0x63])

function withReset(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(RIS.length + bytes.length)
  out.set(RIS)
  out.set(bytes, RIS.length)
  return out
}

export function mountTerminal(o: MountOpts): TermHandle {
  const { client, el, taskId, tabId } = o
  const paintFills = terminalFills(o.engineProtocol)
  if (el.dataset) el.dataset.termEngine = "xterm"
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
  term.open(el)
  const renderer = loadTerminalRenderer(term, () => refit())
  const images = attachKittyImages(term)
  fit.fit()
  const cover = createCover(term, el, serialize)
  let replayed = false
  if (o.snapshot) cover.raise(o.snapshot)
  if (o.focusOnMount) term.focus()

  const expected = streamKey(taskId, tabId, o.leafId)
  let owned = attachments.get(client)
  if (!owned) {
    owned = new Map()
    attachments.set(client, owned)
  }
  const ownership = owned.get(expected) ?? { owners: 0, attached: false }
  ownership.owners++
  owned.set(expected, ownership)
  const detach = () => void client.request("term.detach", { stream: expected }).catch(() => {})
  let stream: string | null = null
  let alive = false
  let held: Array<{ bytes: Uint8Array; chars: number }> | null = null
  let disposed = false
  const replies = createReplyGate((data) => {
    if (stream && alive) void client.request("term.input", { stream, data }).catch(() => {})
  })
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

  const offData = client.on("term.data", (raw) => {
    const p = streamPayload(raw)
    if (!p?.data || p.stream !== expected) return
    const bytes = decode(p.data)
    if (held) held.push({ bytes, chars: p.data.length })
    else if (stream) writeAcked(bytes, p.data.length)
  })
  const nudgeRepaint = (owner: string): Promise<unknown> => {
    if (term.rows <= 2) return Promise.resolve()
    const { cols, rows } = term
    return client
      .request("term.resize", { stream: owner, cols, rows: rows - 1 })
      .then(() => new Promise((ok) => window.setTimeout(ok, 60)))
      .then(() => (stream === owner ? client.request("term.resize", { stream: owner, cols, rows }) : undefined))
  }
  const offReset = client.on("term.reset", (raw) => {
    const p = resetPayload(raw)
    if (!p || p.stream !== expected || !stream || held) return
    const owner = stream
    images.resetCursorImages()
    replies.replay((parsed) => writeAcked(withReset(decode(p.replay)), p.replay.length, parsed))
    if (alive) void nudgeRepaint(owner).catch(() => {})
  })
  const offExit = client.on("term.exit", (raw) => {
    const p = streamPayload(raw)
    if (!p || p.stream !== expected) return
    alive = false
    o.setNotice({ kind: "exited", code: p.code ?? null })
    images.resetCursorImages()
    o.onExit(p.code ?? null)
  })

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
    if (drawn) requestAnimationFrame(() => requestAnimationFrame(() => o.onPainted?.()))
    else o.onPainted?.()
  }
  const attach = async (): Promise<void> => {
    held = []
    stream = null
    try {
      const res = await client.request<{
        stream: string
        alive: boolean
        restored?: boolean
        replay: string
        cols?: number
        rows?: number
      }>("term.attach", {
        taskId,
        tabId,
        ...(o.leafId && o.leafId !== "leaf-1" ? { leafId: o.leafId } : {}),
        cols: term.cols,
        rows: term.rows,
        acks: true,
      })
      const current = owned.get(expected)
      if (current) current.attached = true
      else detach()
      if (disposed) return
      smooth.reset()
      if (replayed && !cover.raised) cover.raise(cover.snapshot())
      replayed = true
      heldBack = null
      ignoreWipe = true
      replies.replay((parsed) => {
        images.resetCursorImages()
        const bytes = decode(res.replay)
        images.push(bytes)
        term.write(withReset(paintFills(bytes, true)), () => {
          ignoreWipe = false
          parsed()
          painted(true)
        })
      })
      for (const h of held) writeAcked(h.bytes, h.chars)
      stream = res.stream
      alive = res.alive
      if (res.alive) syncTermColors(client, res.stream)
      if (res.alive && term.rows > 2) {
        void nudgeRepaint(res.stream)
          .then(() => window.setTimeout(cover.lower, 250))
          .catch(cover.lower)
      } else cover.lower()
      if (res.alive && document.activeElement === term.textarea) activeStream.set(res.stream)
      o.setNotice(res.alive ? { kind: "none" } : res.restored ? { kind: "restored" } : { kind: "exited", code: null })
    } catch (err) {
      if (disposed) return
      if (err instanceof BridgeRequestError && err.code === "TAB_NOT_LIVE") o.setNotice({ kind: "notLive" })
      else if (!(err instanceof BridgeRequestError && err.code === "NOT_CONNECTED")) {
        o.setNotice({ kind: "failed", message: err instanceof Error ? err.message : String(err) })
      }
    } finally {
      held = null
      if (!stream) {
        cover.lower()
        painted(false)
      }
    }
  }
  const sized = () => el.clientWidth > 0 && el.clientHeight > 0
  let attachWhenSized = false
  const offOpen = client.onOpen(() => {
    attachWhenSized = !sized()
    if (!attachWhenSized) void attach()
  })

  let ctrlNext: (() => void) | null = null
  const input = term.onData((data) => {
    if (ctrlNext && data.length === 1) {
      const used = ctrlNext
      ctrlNext = null
      used()
      replies.forward(ctrlChord(data))
    } else replies.forward(data)
  })
  const typing = createTyping(term)
  const detachDictation = attachDictationGuard(term, (data) => replies.forward(data), typing.onKey)
  let claimedAt = 0
  const claimSize = () => {
    if (!stream || !alive) return
    claimedAt = Date.now()
    void client.request("term.resize", { stream, cols: term.cols, rows: term.rows }).catch(() => {})
  }
  const keyed = typing.onKey(() => {
    if (Date.now() - claimedAt > 1000) claimSize()
  })
  let resizeTimer: number | null = null
  const resize = term.onResize(({ cols, rows }) => {
    if (resizeTimer !== null) window.clearTimeout(resizeTimer)
    resizeTimer = window.setTimeout(() => {
      if (stream && alive) void client.request("term.resize", { stream, cols, rows }).catch(() => {})
    }, 80)
  })
  function refit(): void {
    if (layoutMoving.get() !== null || !sized()) return
    const active = term.buffer?.active
    const atBottom = active ? linesFromBottom(active) === 0 : false
    fit.fit()
    const next = term.buffer?.active
    if (next) {
      if (atBottom && linesFromBottom(next) > 0) term.scrollToBottom()
      reportScroll()
    }
    if (attachWhenSized) {
      attachWhenSized = false
      void attach()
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
    if (stream && alive) syncTermColors(client, stream)
  })

  const detachCopy = attachCopy(term, el, typing, o.copyText, o.pasteImage, replies.replaying)

  const textarea = term.textarea
  let heldBack: number | null = null
  let ignoreWipe = false
  let lastWipe = 0
  const smooth = createSmoothScroll(term, () => {
    heldBack = null
  })
  const detachWheel = attachWheelScroll(el, term, smooth)
  const detachTouch = attachTouchScroll(el, term, smooth)
  const onScrollbarDown = (e: MouseEvent) => {
    if (!(e.target instanceof Element && e.target.closest(".scrollbar"))) return
    heldBack = null
    smooth.reset()
  }
  el.addEventListener("mousedown", onScrollbarDown, { capture: true })
  const revealSlider = () => markScrolling(el)
  el.addEventListener("wheel", revealSlider, { capture: true, passive: true })
  el.addEventListener("touchmove", revealSlider, { capture: true, passive: true })
  const noteWipe = () => {
    if (!ignoreWipe && term.buffer.active.type === "normal") {
      const back = linesFromBottom(term.buffer.active)
      if (heldBack === null && back > 0) heldBack = back
      lastWipe = performance.now()
    }
    return false
  }
  const wipeScrollback = term.parser.registerCsiHandler({ final: "J" }, (params) =>
    params[0] === 3 ? noteWipe() : false,
  )
  const wipeAll = term.parser.registerEscHandler({ final: "c" }, noteWipe)
  const followInput = () => {
    heldBack = null
    smooth.reset()
    if (linesFromBottom(term.buffer.active) > 0) term.scrollToBottom()
  }
  const typed = typing.onKey(followInput)
  textarea?.addEventListener("paste", followInput)
  textarea?.addEventListener("compositionend", followInput)

  let lastScrolled = -1
  const reportScroll = () => {
    const next = linesFromBottom(term.buffer.active)
    if (next === lastScrolled) return
    lastScrolled = next
    o.onScrolled(next)
  }
  const scroll = term.onScroll(reportScroll)
  const written = term.onWriteParsed(() => {
    if (heldBack !== null && performance.now() - lastWipe > 1000) heldBack = null
    const target = viewportAfterWrite(heldBack, term.buffer.active)
    if (target !== null) term.scrollToLine(target)
    reportScroll()
  })
  const userScroll = (move: () => void) => {
    heldBack = null
    smooth.reset()
    move()
  }

  const focused = () => {
    activeStream.set(stream)
    claimSize()
    o.onFocusChange(true)
  }
  const blurred = () => o.onFocusChange(false)
  textarea?.addEventListener("focus", focused)
  textarea?.addEventListener("blur", blurred)

  return {
    term,
    stream: expected,
    scrollLines: (lines) => userScroll(() => term.scrollLines(lines)),
    scrollToTop: () => userScroll(() => term.scrollToTop()),
    scrollToBottom: () => userScroll(() => term.scrollToBottom()),
    armCtrl: (onUsed) => {
      ctrlNext = onUsed
    },
    reattach: attach,
    snapshot: cover.snapshot,
    rest: renderer.suspend,
    wake() {
      renderer.resume()
      sizeOwner.reclaim()
    },
    dispose() {
      disposed = true
      cover.lower()
      observer.disconnect()
      offNarrow()
      detachWheel()
      detachTouch()
      smooth.dispose()
      el.removeEventListener("mousedown", onScrollbarDown, { capture: true })
      el.removeEventListener("wheel", revealSlider, { capture: true })
      el.removeEventListener("touchmove", revealSlider, { capture: true })
      textarea?.removeEventListener("paste", followInput)
      textarea?.removeEventListener("compositionend", followInput)
      wipeScrollback.dispose()
      wipeAll.dispose()
      typed.dispose()
      offTheme()
      offScroll()
      offMoving()
      sizeOwner.dispose()
      if (resizeTimer !== null) window.clearTimeout(resizeTimer)
      detachCopy()
      textarea?.removeEventListener("focus", focused)
      textarea?.removeEventListener("blur", blurred)
      scroll.dispose()
      written.dispose()
      input.dispose()
      detachDictation()
      keyed.dispose()
      typing.dispose()
      resize.dispose()
      offOpen()
      offData()
      offExit()
      offReset()
      acks.dispose()
      if (stream && activeStream.get() === stream) activeStream.set(null)
      ownership.owners--
      if (ownership.owners === 0) {
        owned.delete(expected)
        if (ownership.attached) detach()
      }
      images.dispose()
      term.dispose()
      renderer.dispose()
    },
  }
}
