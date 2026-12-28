import type { TerminalBufferState } from "@gespenst/core/headless"
import "@gespenst/core/style.css"
import { type GhosttyTerminal, createGhosttyTerminal } from "../../ghostty/terminal.ts"
import { markScrolling } from "../../lib/scroll-reveal.ts"
import { terminalFontFamily, terminalTheme } from "../../settings/prefs-theme.ts"
import { prefsStore } from "../../settings/prefs.ts"
import { activeStream, layoutMoving } from "../../ui.ts"
import { attachDictationGuard } from "../composer/term-dictation.ts"
import { type StreamHold, holdStream } from "../stream/stream-hold.ts"
import { type TermHandle, streamKey } from "../term-contract.ts"
import { termScrollbackRows } from "../term-engine.ts"
import { ctrlChord } from "../term-keys.ts"
import { FONT_FAMILY, XTERM_THEME, syncTermColors, termFontSize, termLook } from "../term-look.ts"
import { createResizeSender } from "../term-wire.ts"
import { reclaimTerminalSize } from "../xterm/term-focus.ts"
import type { MountOpts } from "../xterm/term-mount.ts"
import { openTerminalLink } from "../xterm/term-open-link.ts"
import { attachGhosttyCopy } from "./term-ghostty-copy.ts"
import { createGhosttyCover } from "./term-ghostty-cover.ts"
import { attachGhosttyImages } from "./term-ghostty-images.ts"
import { attachGhosttyLinks } from "./term-ghostty-links.ts"
import { createReveal } from "./term-ghostty-reveal.ts"
import {
  bindGhosttyAppearance,
  createGhosttyFacade,
  paintGhosttyHost,
  preloadGhosttyRuntime,
  repaintGhostty,
  toGhosttyTheme,
} from "./term-ghostty-runtime.ts"
import { ghosttyScreenRows } from "./term-ghostty-screen.ts"
import { attachGhosttyScroll } from "./term-ghostty-scroll.ts"
import { createGhosttyStream, startEarlyGhosttyAttach } from "./term-mount-ghostty-stream.ts"

export { preloadGhosttyRuntime }

const utf8 = new TextDecoder()

async function openGhostty(el: HTMLElement, sized: () => boolean): Promise<GhosttyTerminal> {
  if (el.dataset) Object.assign(el.dataset, { termEngine: "ghostty", termReady: "0" })
  const look = termLook()
  paintGhosttyHost(el)
  const { wasm, callbacksWasm } = await preloadGhosttyRuntime()
  const theme = (terminalTheme.get() ?? XTERM_THEME) as typeof XTERM_THEME
  paintGhosttyHost(el)
  return createGhosttyTerminal({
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
}

function bindGhosttySelection(el: HTMLElement, gterm: GhosttyTerminal, isDisposed: () => boolean) {
  let cachedSelection = ""
  const listeners = new Set<() => void>()
  const refreshSelection = () => {
    void gterm
      .getSelection()
      .then((text) => {
        if (isDisposed() || text === cachedSelection) return
        cachedSelection = text
        for (const fn of listeners) fn()
      })
      .catch(() => {})
  }
  const offSelection = gterm.on("selectionChange", refreshSelection)
  const onSelectUp = () => refreshSelection()
  el.addEventListener("mouseup", onSelectUp)
  return {
    get: () => cachedSelection,
    clear() {
      cachedSelection = ""
      gterm.clearSelection()
      for (const fn of listeners) fn()
    },
    onChange(cb: () => void) {
      listeners.add(cb)
      return { dispose: () => void listeners.delete(cb) }
    },
    dispose() {
      offSelection.dispose()
      el.removeEventListener("mouseup", onSelectUp)
    },
  }
}

interface GhosttyInputDeps {
  readonly o: MountOpts
  readonly el: HTMLElement
  readonly gterm: GhosttyTerminal
  readonly cover: ReturnType<typeof createGhosttyCover>
  readonly selection: ReturnType<typeof bindGhosttySelection>
  readonly io: ReturnType<typeof createGhosttyStream>
  readonly resizer: ReturnType<typeof createResizeSender>
  readonly getLastState: () => TerminalBufferState | null
  readonly followInput: () => void
  readonly isDisposed: () => boolean
}

function bindGhosttyTextarea(
  el: HTMLElement,
  textarea: HTMLTextAreaElement | null,
  d: Pick<GhosttyInputDeps, "o" | "gterm" | "cover" | "io" | "resizer" | "followInput">,
) {
  const revealSlider = () => markScrolling(el)
  el.addEventListener("wheel", revealSlider, { capture: true, passive: true })
  el.addEventListener("touchmove", revealSlider, { capture: true, passive: true })
  const focused = () => {
    activeStream.set(d.io.getStream())
    const { cols, rows } = d.gterm.geometry
    d.resizer.claim(cols, rows)
    d.o.onFocusChange(true)
  }
  const blurred = () => {
    d.cover.captureNow()
    d.o.onFocusChange(false)
  }
  textarea?.addEventListener("focus", focused)
  textarea?.addEventListener("blur", blurred)
  textarea?.addEventListener("paste", d.followInput)
  textarea?.addEventListener("compositionend", d.followInput)
  return () => {
    el.removeEventListener("wheel", revealSlider, { capture: true })
    el.removeEventListener("touchmove", revealSlider, { capture: true })
    textarea?.removeEventListener("focus", focused)
    textarea?.removeEventListener("blur", blurred)
    textarea?.removeEventListener("paste", d.followInput)
    textarea?.removeEventListener("compositionend", d.followInput)
  }
}

function bindGhosttyInput(d: GhosttyInputDeps) {
  const { o, el, gterm, selection, io, resizer, followInput, isDisposed } = d
  const dataListeners = new Set<(data: string) => void>()
  const keyListeners = new Set<() => void>()
  const notifyKey = () => {
    for (const fn of keyListeners) fn()
  }
  const onKey = (listener: () => void) => {
    keyListeners.add(listener)
    return { dispose: () => void keyListeners.delete(listener) }
  }
  let ctrlNext: (() => void) | null = null
  const offInput = gterm.on("input", ({ data, source }) => {
    const text = utf8.decode(data)
    if (source === "key" || source === "text") {
      notifyKey()
      followInput()
      const { cols, rows } = gterm.geometry
      resizer.claimIfStale(cols, rows)
    }
    if (ctrlNext && text.length === 1 && (source === "key" || source === "text")) {
      const used = ctrlNext
      ctrlNext = null
      used()
      const chord = ctrlChord(text)
      for (const fn of dataListeners) fn(chord)
      io.replies.forward(chord)
    } else {
      for (const fn of dataListeners) fn(text)
      io.replies.forward(text)
    }
  })
  const sendInput = (data: string) => {
    notifyKey()
    followInput()
    io.replies.forward(data)
  }
  const detachCopy = attachGhosttyCopy({
    el,
    gterm,
    getSelection: selection.get,
    clearSelection: selection.clear,
    sendInput,
    copyText: o.copyText,
    replaying: io.replies.replaying,
    pasteImage: o.pasteImage,
  })
  const textarea = gterm.element.querySelector("textarea")
  const detachTextarea = bindGhosttyTextarea(el, textarea, d)
  const facade = createGhosttyFacade({
    gterm,
    textarea,
    getState: d.getLastState,
    getSelection: selection.get,
    clearSelection: selection.clear,
    onSelectionChange: selection.onChange,
    onData: (cb) => {
      dataListeners.add(cb)
      return { dispose: () => void dataListeners.delete(cb) }
    },
    input: sendInput,
    paste: (data) => {
      followInput()
      gterm.paste(data)
    },
    refresh: () => {
      if (!isDisposed()) repaintGhostty(gterm)
    },
  })
  const detachDictation = attachDictationGuard(facade, (data) => io.replies.forward(data), onKey)
  return {
    facade,
    armCtrl: (onUsed: (() => void) | null) => {
      ctrlNext = onUsed
    },
    dispose() {
      offInput.dispose()
      detachCopy()
      detachDictation()
      detachTextarea()
    },
  }
}

function bindGhosttyLayout(d: {
  o: MountOpts
  el: HTMLElement
  gterm: GhosttyTerminal
  sized: () => boolean
  io: ReturnType<typeof createGhosttyStream>
  resizer: ReturnType<typeof createResizeSender>
  links: ReturnType<typeof attachGhosttyLinks>
  images: ReturnType<typeof attachGhosttyImages>
  cover: ReturnType<typeof createGhosttyCover>
  reveal: ReturnType<typeof createReveal>
  isDisposed: () => boolean
  onState: (state: TerminalBufferState, back: number) => void
}) {
  const { o, el, gterm, sized, io, resizer, links, images, cover, reveal, isDisposed, onState } = d
  let attachWhenSized = false
  const offOpen = o.client.onOpen(() => {
    attachWhenSized = !sized()
    if (attachWhenSized) io.lapse()
    else void io.attach()
  })
  const claimSize = () => {
    const { cols, rows } = gterm.geometry
    resizer.claim(cols, rows)
  }
  const offResize = gterm.on("resize", ({ cols, rows }) => {
    links.invalidate()
    images.redraw()
    resizer.schedule(cols, rows)
  })
  const refit = () => {
    if (layoutMoving.get() !== null || !sized()) return
    gterm.fit()
    if (attachWhenSized) {
      attachWhenSized = false
      void io.attach()
    }
  }
  const observer = new ResizeObserver(refit)
  observer.observe(el)
  const offMoving = layoutMoving.subscribe(refit)
  const sizeOwner = reclaimTerminalSize(sized, refit, claimSize)
  const onVisible = () => {
    if (document.visibilityState === "visible" && !isDisposed()) repaintGhostty(gterm)
  }
  document.addEventListener("visibilitychange", onVisible)
  const offAppearance = bindGhosttyAppearance(el, gterm, isDisposed, () => {
    images.redraw()
    const s = io.getStream()
    if (s && io.isAlive()) syncTermColors(o.client, s)
  })
  const offViewport = gterm.on("viewportChange", ({ state }) => {
    io.noteRendered()
    reveal.retry()
    links.invalidate()
    const back = Math.max(0, state.scrollbackRows - state.viewportY)
    images.redraw(back)
    cover.scheduleCapture()
    onState(state, back)
  })
  return {
    reclaim: sizeOwner.reclaim,
    dispose() {
      document.removeEventListener("visibilitychange", onVisible)
      observer.disconnect()
      offMoving()
      sizeOwner.dispose()
      offAppearance()
      offViewport.dispose()
      offResize.dispose()
      resizer.dispose()
      offOpen()
    },
  }
}

function buildGhosttyHandle(d: {
  o: MountOpts
  expected: string
  gterm: GhosttyTerminal
  sized: () => boolean
  cover: ReturnType<typeof createGhosttyCover>
  layout: ReturnType<typeof bindGhosttyLayout>
  selection: ReturnType<typeof bindGhosttySelection>
  input: ReturnType<typeof bindGhosttyInput>
  smooth: ReturnType<typeof attachGhosttyScroll>
  links: ReturnType<typeof attachGhosttyLinks>
  images: ReturnType<typeof attachGhosttyImages>
  io: ReturnType<typeof createGhosttyStream>
  ownership: StreamHold
  writeListeners: Set<() => void>
  markDisposed: () => void
}): TermHandle {
  const { o, expected, gterm, sized, cover, layout, selection, input, smooth, links, images, io, ownership } = d
  const userScroll = (move: () => void) => {
    smooth.reset()
    move()
  }
  return {
    term: input.facade,
    screen: {
      read: () => gterm.readViewport().then((snap) => ghosttyScreenRows(snap.viewportRows, gterm.geometry.cols)),
      onWrite: (cb) => {
        d.writeListeners.add(cb)
        return { dispose: () => void d.writeListeners.delete(cb) }
      },
    },
    stream: expected,
    scrollLines: (lines) => userScroll(() => gterm.scrollLines(lines)),
    scrollToTop: () => userScroll(() => gterm.scrollToTop()),
    scrollToBottom: () => userScroll(() => gterm.scrollToBottom()),
    armCtrl: input.armCtrl,
    reattach: io.attach,
    setEngine: io.setEngine,
    snapshot: cover.snapshot,
    rest: () => cover.captureNow(),
    wake: () => {
      layout.reclaim()
      if (!io.getStream() && o.client.conn.get().state === "open" && sized()) void io.attach()
      repaintGhostty(gterm)
    },
    dispose() {
      d.markDisposed()
      cover.dispose()
      layout.dispose()
      selection.dispose()
      input.dispose()
      smooth.dispose()
      links.dispose()
      images.dispose()
      io.dispose()
      ownership.release()
      gterm.dispose()
    },
  }
}

export async function mountGhosttyTerminal(o: MountOpts): Promise<TermHandle> {
  const { client, el, taskId, tabId } = o
  const sized = () => el.clientWidth > 0 && el.clientHeight > 0
  const expected = streamKey(taskId, tabId, o.leafId)
  const ownership = holdStream(client, expected)
  const early = startEarlyGhosttyAttach(o, expected, sized)
  if (early) ownership.hold()
  let gterm: GhosttyTerminal
  try {
    gterm = await openGhostty(el, sized)
  } catch (err) {
    early?.stopListening()
    ownership.release()
    void early?.request.then(ownership.markAttached, () => {})
    throw err
  }

  let disposed = false
  const cover = createGhosttyCover(gterm, el)
  if (o.snapshot) cover.raise(o.snapshot)
  if (o.focusOnMount()) gterm.focus()

  let lastState: TerminalBufferState | null = null
  let lastScrolled = -1
  const images = attachGhosttyImages(gterm, () => (terminalTheme.get() ?? XTERM_THEME).background ?? "#000")
  const writeListeners = new Set<() => void>()
  const reveal = createReveal(
    gterm,
    el,
    () => o.onPainted?.(),
    () => disposed,
  )
  let forwardReply: (data: string) => void = () => {}
  const smooth = attachGhosttyScroll(
    el,
    gterm,
    () => lastState,
    (data) => forwardReply(data),
  )
  const io = createGhosttyStream({
    o,
    expected,
    gterm,
    cover,
    ownership,
    reveal,
    smooth,
    sized,
    isDisposed: () => disposed,
    onWrote: () => {
      for (const cb of writeListeners) cb()
    },
    early,
  })
  forwardReply = io.replies.forward
  const resizer = createResizeSender(client, io.getStream, io.isAlive)
  const selection = bindGhosttySelection(el, gterm, () => disposed)
  const links = attachGhosttyLinks(el, gterm, openTerminalLink, () => selection.get().length > 0)
  const layout = bindGhosttyLayout({
    o,
    el,
    gterm,
    sized,
    io,
    resizer,
    links,
    images,
    cover,
    reveal,
    isDisposed: () => disposed,
    onState: (state, back) => {
      lastState = state
      if (back !== lastScrolled) {
        lastScrolled = back
        o.onScrolled(back)
      }
    },
  })
  const input = bindGhosttyInput({
    o,
    el,
    gterm,
    cover,
    selection,
    io,
    resizer,
    getLastState: () => lastState,
    followInput: () => {
      smooth.reset()
      if (lastScrolled > 0) gterm.scrollToBottom()
    },
    isDisposed: () => disposed,
  })
  return buildGhosttyHandle({
    o,
    expected,
    gterm,
    sized,
    cover,
    layout,
    selection,
    input,
    smooth,
    links,
    images,
    io,
    ownership,
    writeListeners,
    markDisposed: () => {
      disposed = true
    },
  })
}
