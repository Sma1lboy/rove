import type { TerminalBufferState } from "@gespenst/core/headless"
import "@gespenst/core/style.css"
import { BridgeRequestError } from "./bridge.ts"
import { nudgeReplay, replayFrame } from "./ghostty/replay.ts"
import { type GhosttyTerminal, createGhosttyTerminal } from "./ghostty/terminal.ts"
import { terminalFontFamily, terminalTheme } from "./prefs-theme.ts"
import { prefsStore } from "./prefs.ts"
import { markScrolling } from "./scroll-reveal.ts"
import { type TermHandle, streamKey } from "./term-contract.ts"
import { attachDictationGuard } from "./term-dictation.ts"
import { termScrollbackRows } from "./term-engine.ts"
import { terminalFills } from "./term-fills.ts"
import { reclaimTerminalSize } from "./term-focus.ts"
import { attachGhosttyCopy } from "./term-ghostty-copy.ts"
import { createGhosttyCover } from "./term-ghostty-cover.ts"
import { attachGhosttyImages } from "./term-ghostty-images.ts"
import { attachGhosttyLinks } from "./term-ghostty-links.ts"
import {
  bindGhosttyAppearance,
  claimGhosttyStream,
  createGhosttyFacade,
  paintGhosttyHost,
  preloadGhosttyRuntime,
  repaintGhostty,
  toGhosttyTheme,
  withReset,
} from "./term-ghostty-runtime.ts"
import { ghosttyScreenRows } from "./term-ghostty-screen.ts"
import { attachGhosttyScroll } from "./term-ghostty-scroll.ts"
import { ctrlChord } from "./term-keys.ts"
import { FONT_FAMILY, XTERM_THEME, termFontSize, termLook } from "./term-look.ts"
import type { MountOpts } from "./term-mount.ts"
import { createReplyGate } from "./term-replies.ts"
import { createAcks, decode, resetPayload, streamPayload } from "./term-wire.ts"
import { activeStream, layoutMoving } from "./ui.ts"

export { preloadGhosttyRuntime }

const utf8 = new TextDecoder()

export async function mountGhosttyTerminal(o: MountOpts): Promise<TermHandle> {
  const { client, el, taskId, tabId } = o
  const paintFills = terminalFills(o.engineProtocol)
  if (el.dataset) Object.assign(el.dataset, { termEngine: "ghostty", termReady: "0" })
  const look = termLook()
  paintGhosttyHost(el)

  const sized = () => el.clientWidth > 0 && el.clientHeight > 0
  const { wasm, callbacksWasm } = await preloadGhosttyRuntime()
  const theme = (terminalTheme.get() ?? XTERM_THEME) as typeof XTERM_THEME
  paintGhosttyHost(el)
  const gterm: GhosttyTerminal = await createGhosttyTerminal({
    container: el,
    wasm,
    callbacksWasm,
    fontFamily: terminalFontFamily.get() ?? FONT_FAMILY,
    fontSizePx: termFontSize(),
    lineHeight: look.lineHeight,
    fontWeight: prefsStore.get().prefs.termFontWeight,
    fontWeightBold: "bold",
    letterSpacingPx: look.letterSpacing,
    ligatures: prefsStore.get().prefs.fontLigatures,
    scrollbackLines: termScrollbackRows(),
    defaultCursorStyle: look.cursorStyle,
    defaultCursorBlink: look.cursorBlink,
    theme: toGhosttyTheme(theme),
    ...(sized() ? {} : { cols: 80, rows: 24 }),
  })

  let disposed = false
  const cover = createGhosttyCover(gterm, el)
  let replayed = false
  if (o.snapshot) cover.raise(o.snapshot)
  if (o.focusOnMount) gterm.focus()

  const expected = streamKey(taskId, tabId, o.leafId)
  const ownership = claimGhosttyStream(client, expected)

  let stream: string | null = null
  let alive = false
  let held: Array<{ bytes: Uint8Array; chars: number }> | null = null
  let lastState: TerminalBufferState | null = null
  let lastScrolled = -1
  let cachedSelection = ""
  const selectionListeners = new Set<() => void>()
  const dataListeners = new Set<(data: string) => void>()
  const keyListeners = new Set<() => void>()

  const notifyKey = () => {
    for (const fn of keyListeners) fn()
  }
  const onKey = (listener: () => void) => {
    keyListeners.add(listener)
    return { dispose: () => void keyListeners.delete(listener) }
  }

  const replies = createReplyGate((data) => {
    if (stream && alive) void client.request("term.input", { stream, data }).catch(() => {})
  })
  const acks = createAcks((chars) => {
    if (stream) void client.request("term.ack", { stream, chars }).catch(() => {})
  })
  const images = attachGhosttyImages(gterm, () => (terminalTheme.get() ?? XTERM_THEME).background ?? "#000")

  const writeListeners = new Set<() => void>()
  const wrote = () => {
    for (const cb of writeListeners) cb()
  }

  const writeAcked = (bytes: Uint8Array, chars: number, parsed?: () => void) => {
    images.push(bytes)
    void gterm
      .writeAsync(paintFills(bytes, !!parsed))
      .then(() => {
        if (disposed) return
        acks.parsed(chars)
        wrote()
      })
      .catch(() => {})
    if (parsed) void gterm.whenEarlierWritesParsed().then(parsed, () => {})
  }

  let firstFrame: ReturnType<typeof replayFrame> | undefined
  const offData = client.on("term.data", (raw) => {
    const p = streamPayload(raw)
    if (!p?.data || p.stream !== expected) return
    const bytes = decode(p.data)
    if (held) held.push({ bytes, chars: p.data.length })
    else if (stream) {
      firstFrame?.live()
      writeAcked(bytes, p.data.length)
    }
  })

  const nudgeRepaint = (owner: string) => nudgeReplay(client, owner, () => (stream === owner ? gterm.geometry : null))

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

  const reveal = () => {
    if (disposed) return
    if (el.dataset) el.dataset.termReady = "1"
    o.onPainted?.()
  }
  let paintedOnce = false
  const painted = (drawn: boolean) => {
    if (paintedOnce) return
    paintedOnce = true
    if (el.dataset) el.dataset.termPainted = "1"
    if (drawn) requestAnimationFrame(() => requestAnimationFrame(reveal))
    else reveal()
  }

  const smooth = attachGhosttyScroll(
    el,
    gterm,
    () => lastState,
    (data) => replies.forward(data),
  )

  const attach = async (): Promise<void> => {
    firstFrame?.dispose()
    firstFrame = undefined
    held = []
    stream = null
    try {
      if (sized()) gterm.fit()
      const { cols, rows } = gterm.geometry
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
        cols,
        rows,
        acks: true,
      })
      ownership.markAttached()
      if (disposed) return
      smooth.reset()
      if (replayed && !cover.raised) cover.raise(cover.snapshot())
      replayed = true
      if (sized()) gterm.fit()
      const frame =
        !paintedOnce && res.alive && res.replay && gterm.geometry.rows > 2
          ? replayFrame(() => painted(true))
          : undefined
      firstFrame = frame
      replies.replay((parsed) => {
        images.resetCursorImages()
        const bytes = decode(res.replay)
        images.push(bytes)
        void gterm
          .writeAsync(withReset(paintFills(bytes, true)))
          .then(() => {
            if (disposed) return
            if (frame) frame.parsed()
            else painted(true)
            wrote()
            requestAnimationFrame(() =>
              requestAnimationFrame(() => {
                if (!disposed) repaintGhostty(gterm)
              }),
            )
          })
          .catch(() => {
            if (!disposed) painted(false)
          })
        void gterm.whenEarlierWritesParsed().then(parsed, () => {})
      })
      for (const h of held) writeAcked(h.bytes, h.chars)
      stream = res.stream
      alive = res.alive
      if (res.alive && gterm.geometry.rows > 2) {
        void nudgeRepaint(res.stream)
          .then(() => {
            frame?.resized()
            window.setTimeout(cover.lower, 250)
          })
          .catch(cover.lower)
      } else cover.lower()
      const textarea = gterm.element.querySelector("textarea")
      if (res.alive && document.activeElement === textarea) activeStream.set(res.stream)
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

  let attachWhenSized = false
  const offOpen = client.onOpen(() => {
    attachWhenSized = !sized()
    if (!attachWhenSized) void attach()
  })

  let ctrlNext: (() => void) | null = null
  let claimedAt = 0
  const claimSize = () => {
    if (!stream || !alive) return
    claimedAt = Date.now()
    const { cols, rows } = gterm.geometry
    void client.request("term.resize", { stream, cols, rows }).catch(() => {})
  }

  const followInput = () => {
    smooth.reset()
    if (lastScrolled > 0) gterm.scrollToBottom()
  }

  const offInput = gterm.on("input", ({ data, source }) => {
    const text = utf8.decode(data)
    if (source === "key" || source === "text") {
      notifyKey()
      followInput()
      if (Date.now() - claimedAt > 1000) claimSize()
    }
    if (ctrlNext && text.length === 1 && (source === "key" || source === "text")) {
      const used = ctrlNext
      ctrlNext = null
      used()
      const chord = ctrlChord(text)
      for (const fn of dataListeners) fn(chord)
      replies.forward(chord)
    } else {
      for (const fn of dataListeners) fn(text)
      replies.forward(text)
    }
  })

  const openLink = (uri: string) => void window.open(uri, "_blank", "noopener")
  const links = attachGhosttyLinks(el, gterm, openLink, () => cachedSelection.length > 0)

  let resizeTimer: number | null = null
  const offResize = gterm.on("resize", ({ cols, rows }) => {
    links.invalidate()
    images.redraw()
    if (resizeTimer !== null) window.clearTimeout(resizeTimer)
    resizeTimer = window.setTimeout(() => {
      if (stream && alive) void client.request("term.resize", { stream, cols, rows }).catch(() => {})
    }, 80)
  })

  const refit = () => {
    if (layoutMoving.get() !== null || !sized()) return
    gterm.fit()
    if (attachWhenSized) {
      attachWhenSized = false
      void attach()
    }
  }
  const observer = new ResizeObserver(refit)
  observer.observe(el)
  const offMoving = layoutMoving.subscribe(refit)
  const sizeOwner = reclaimTerminalSize(sized, refit, claimSize)
  const onVisible = () => {
    if (document.visibilityState === "visible" && !disposed) {
      repaintGhostty(gterm)
    }
  }
  document.addEventListener("visibilitychange", onVisible)

  const offAppearance = bindGhosttyAppearance(
    el,
    gterm,
    () => disposed,
    () => images.redraw(),
  )

  const offViewport = gterm.on("viewportChange", ({ state }) => {
    firstFrame?.rendered()
    lastState = state
    links.invalidate()
    const back = Math.max(0, state.scrollbackRows - state.viewportY)
    images.redraw(back)
    cover.scheduleCapture()
    if (back !== lastScrolled) {
      lastScrolled = back
      o.onScrolled(back)
    }
  })

  const refreshSelection = () => {
    void gterm
      .getSelection()
      .then((text) => {
        if (disposed || text === cachedSelection) return
        cachedSelection = text
        for (const fn of selectionListeners) fn()
      })
      .catch(() => {})
  }
  const offSelection = gterm.on("selectionChange", refreshSelection)
  const onSelectUp = () => refreshSelection()
  el.addEventListener("mouseup", onSelectUp)

  const clearSelection = () => {
    cachedSelection = ""
    gterm.clearSelection()
    for (const fn of selectionListeners) fn()
  }

  const detachCopy = attachGhosttyCopy({
    el,
    gterm,
    getSelection: () => cachedSelection,
    clearSelection,
    sendInput: (data) => {
      notifyKey()
      followInput()
      replies.forward(data)
    },
    copyText: o.copyText,
    replaying: replies.replaying,
    pasteImage: o.pasteImage,
  })

  const revealSlider = () => markScrolling(el)
  el.addEventListener("wheel", revealSlider, { capture: true, passive: true })
  el.addEventListener("touchmove", revealSlider, { capture: true, passive: true })

  const textarea = gterm.element.querySelector("textarea")
  const focused = () => {
    activeStream.set(stream)
    claimSize()
    o.onFocusChange(true)
  }
  const blurred = () => {
    cover.captureNow()
    o.onFocusChange(false)
  }
  textarea?.addEventListener("focus", focused)
  textarea?.addEventListener("blur", blurred)
  textarea?.addEventListener("paste", followInput)
  textarea?.addEventListener("compositionend", followInput)

  const facade = createGhosttyFacade({
    gterm,
    textarea,
    getState: () => lastState,
    getSelection: () => cachedSelection,
    clearSelection,
    onSelectionChange: (cb) => {
      selectionListeners.add(cb)
      return { dispose: () => void selectionListeners.delete(cb) }
    },
    onData: (cb) => {
      dataListeners.add(cb)
      return { dispose: () => void dataListeners.delete(cb) }
    },
    input: (data) => {
      notifyKey()
      followInput()
      replies.forward(data)
    },
    paste: (data) => {
      followInput()
      gterm.paste(data)
    },
    refresh: () => {
      if (!disposed) repaintGhostty(gterm)
    },
  })
  const detachDictation = attachDictationGuard(facade, (data) => replies.forward(data), onKey)

  const userScroll = (move: () => void) => {
    smooth.reset()
    move()
  }

  return {
    term: facade,
    screen: {
      read: () => gterm.readViewport().then((snap) => ghosttyScreenRows(snap.viewportRows, gterm.geometry.cols)),
      onWrite: (cb) => {
        writeListeners.add(cb)
        return { dispose: () => void writeListeners.delete(cb) }
      },
    },
    stream: expected,
    scrollLines: (lines) => userScroll(() => gterm.scrollLines(lines)),
    scrollToTop: () => userScroll(() => gterm.scrollToTop()),
    scrollToBottom: () => userScroll(() => gterm.scrollToBottom()),
    armCtrl: (onUsed) => {
      ctrlNext = onUsed
    },
    reattach: attach,
    snapshot: cover.snapshot,
    rest: () => cover.captureNow(),
    wake: () => {
      sizeOwner.reclaim()
      if (!stream && client.conn.get().state === "open" && sized()) void attach()
      repaintGhostty(gterm)
    },
    dispose() {
      disposed = true
      firstFrame?.dispose()
      document.removeEventListener("visibilitychange", onVisible)
      cover.dispose()
      observer.disconnect()
      offMoving()
      sizeOwner.dispose()
      offAppearance()
      offViewport.dispose()
      offSelection.dispose()
      offInput.dispose()
      offResize.dispose()
      smooth.dispose()
      detachCopy()
      detachDictation()
      links.dispose()
      images.dispose()
      el.removeEventListener("mouseup", onSelectUp)
      el.removeEventListener("wheel", revealSlider, { capture: true })
      el.removeEventListener("touchmove", revealSlider, { capture: true })
      textarea?.removeEventListener("focus", focused)
      textarea?.removeEventListener("blur", blurred)
      textarea?.removeEventListener("paste", followInput)
      textarea?.removeEventListener("compositionend", followInput)
      if (resizeTimer !== null) window.clearTimeout(resizeTimer)
      offOpen()
      offData()
      offExit()
      offReset()
      acks.dispose()
      if (stream && activeStream.get() === stream) activeStream.set(null)
      ownership.release()
      gterm.dispose()
    },
  }
}
