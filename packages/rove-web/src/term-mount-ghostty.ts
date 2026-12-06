import { type BrowserTerminal, type TerminalBufferState, type TerminalTheme, createTerminal } from "@gespenst/core"
import "@gespenst/core/style.css"
import callbacksWasmUrl from "@gespenst/core/ghostty-callbacks.wasm?url"
import ghosttyWasmUrl from "@gespenst/core/ghostty-vt.wasm?url"
import type { Terminal } from "@xterm/xterm"
import { BridgeRequestError } from "./bridge.ts"
import { whenBundledFontReady } from "./bundled-fonts.ts"
import { terminalFontFamily, terminalFontSize, terminalTheme } from "./prefs-theme.ts"
import { prefsStore } from "./prefs.ts"
import { markScrolling } from "./scroll-reveal.ts"
import { type TermHandle, streamKey } from "./term-contract.ts"
import { termScrollbackRows } from "./term-engine.ts"
import { ctrlChord } from "./term-keys.ts"
import { FONT_FAMILY, XTERM_THEME, termFontSize, termLook } from "./term-look.ts"
import type { MountOpts } from "./term-mount.ts"
import { createReplyGate } from "./term-replies.ts"
import { createAcks, decode, resetPayload, streamPayload } from "./term-wire.ts"
import { syncWorkerFonts } from "./term-worker-fonts.ts"
import { activeStream, layoutMoving } from "./ui.ts"

const attachments = new WeakMap<MountOpts["client"], Map<string, { owners: number; attached: boolean }>>()
const RIS = new Uint8Array([0x1b, 0x63])
const utf8 = new TextDecoder()

function withReset(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(RIS.length + bytes.length)
  out.set(RIS)
  out.set(bytes, RIS.length)
  return out
}

function toGhosttyTheme(theme: typeof XTERM_THEME): TerminalTheme {
  return {
    background: theme.background,
    foreground: theme.foreground,
    cursor: theme.cursor,
    cursorAccent: theme.cursorAccent,
    selectionBackground: theme.selectionBackground,
    black: theme.black,
    red: theme.red,
    green: theme.green,
    yellow: theme.yellow,
    blue: theme.blue,
    magenta: theme.magenta,
    cyan: theme.cyan,
    white: theme.white,
    brightBlack: theme.brightBlack,
    brightRed: theme.brightRed,
    brightGreen: theme.brightGreen,
    brightYellow: theme.brightYellow,
    brightBlue: theme.brightBlue,
    brightMagenta: theme.brightMagenta,
    brightCyan: theme.brightCyan,
    brightWhite: theme.brightWhite,
  }
}

export async function mountGhosttyTerminal(o: MountOpts): Promise<TermHandle> {
  const { client, el, taskId, tabId } = o
  if (el.dataset) el.dataset.termEngine = "ghostty"
  const look = termLook()
  const theme = (terminalTheme.get() ?? XTERM_THEME) as typeof XTERM_THEME
  const paintHost = () => {
    el.style.backgroundColor = (terminalTheme.get() ?? XTERM_THEME).background ?? ""
  }
  paintHost()

  const sized = () => el.clientWidth > 0 && el.clientHeight > 0
  const initialFamily = terminalFontFamily.get() ?? FONT_FAMILY
  const gterm: BrowserTerminal = await createTerminal({
    container: el,
    worker: "dedicated",
    renderer: "auto",
    wasm: new URL(ghosttyWasmUrl, window.location.href),
    callbacksWasm: new URL(callbacksWasmUrl, window.location.href),
    fontFamily: initialFamily,
    fontSizePx: termFontSize(),
    lineHeight: look.lineHeight,
    fontWeight: prefsStore.get().prefs.termFontWeight,
    letterSpacingPx: look.letterSpacing,
    scrollbackLines: termScrollbackRows(),
    defaultCursorStyle: look.cursorStyle,
    defaultCursorBlink: look.cursorBlink,
    theme: toGhosttyTheme(theme),
    accessibility: "basic",
    ...(sized() ? {} : { cols: 80, rows: 24 }),
  })

  let disposed = false
  const loadedFonts = new Set<string>()
  const loadFontsFor = (family: string) => {
    const ready = whenBundledFontReady(family)
    const run = () => {
      if (disposed) return
      void syncWorkerFonts(gterm, family, loadedFonts).then((changed) => {
        if (!disposed && changed) void gterm.setFont({ family }).catch(() => {})
      })
    }
    if (ready) void ready.then(run)
    else run()
  }
  loadFontsFor(initialFamily)

  if (o.focusOnMount) gterm.focus()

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
  let lastState: TerminalBufferState | null = null
  let cachedSelection = ""
  const selectionListeners = new Set<() => void>()

  const replies = createReplyGate((data) => {
    if (stream && alive) void client.request("term.input", { stream, data }).catch(() => {})
  })
  const acks = createAcks((chars) => {
    if (stream) void client.request("term.ack", { stream, chars }).catch(() => {})
  })

  const writeAcked = (bytes: Uint8Array, chars: number, parsed?: () => void) => {
    void gterm
      .writeAsync(bytes)
      .then(() => {
        if (disposed) return
        parsed?.()
        acks.parsed(chars)
      })
      .catch(() => {})
  }

  const offData = client.on("term.data", (raw) => {
    const p = streamPayload(raw)
    if (!p?.data || p.stream !== expected) return
    const bytes = decode(p.data)
    if (held) held.push({ bytes, chars: p.data.length })
    else if (stream) writeAcked(bytes, p.data.length)
  })

  const nudgeRepaint = (owner: string): Promise<unknown> => {
    const { cols, rows } = gterm.geometry
    if (rows <= 2) return Promise.resolve()
    return client
      .request("term.resize", { stream: owner, cols, rows: rows - 1 })
      .then(() => new Promise((ok) => window.setTimeout(ok, 60)))
      .then(() => (stream === owner ? client.request("term.resize", { stream: owner, cols, rows }) : undefined))
  }

  const offReset = client.on("term.reset", (raw) => {
    const p = resetPayload(raw)
    if (!p || p.stream !== expected || !stream || held) return
    const owner = stream
    replies.replay((parsed) => writeAcked(withReset(decode(p.replay)), p.replay.length, parsed))
    if (alive) void nudgeRepaint(owner).catch(() => {})
  })

  const offExit = client.on("term.exit", (raw) => {
    const p = streamPayload(raw)
    if (!p || p.stream !== expected) return
    alive = false
    o.setNotice({ kind: "exited", code: p.code ?? null })
    o.onExit(p.code ?? null)
  })

  let paintedOnce = false
  const painted = (drawn: boolean) => {
    if (paintedOnce) return
    paintedOnce = true
    if (drawn) requestAnimationFrame(() => requestAnimationFrame(() => o.onPainted?.()))
    else o.onPainted?.()
  }

  const attach = async (): Promise<void> => {
    held = []
    stream = null
    try {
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
      const current = owned.get(expected)
      if (current) current.attached = true
      else detach()
      if (disposed) return
      replies.replay((parsed) => {
        const bytes = decode(res.replay)
        void gterm
          .writeAsync(withReset(bytes))
          .then(() => {
            if (disposed) return
            parsed()
            painted(true)
          })
          .catch(() => {})
      })
      for (const h of held) writeAcked(h.bytes, h.chars)
      stream = res.stream
      alive = res.alive
      if (res.alive && gterm.geometry.rows > 2) void nudgeRepaint(res.stream).catch(() => {})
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
      if (!stream) painted(false)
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

  const offInput = gterm.on("input", ({ data, source }) => {
    const text = utf8.decode(data)
    if ((source === "key" || source === "text") && Date.now() - claimedAt > 1000) claimSize()
    if (ctrlNext && text.length === 1 && (source === "key" || source === "text")) {
      const used = ctrlNext
      ctrlNext = null
      used()
      replies.forward(ctrlChord(text))
    } else {
      replies.forward(text)
    }
  })

  let resizeTimer: number | null = null
  const offResize = gterm.on("resize", ({ cols, rows }) => {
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

  const offTheme = terminalTheme.subscribe(() => {
    paintHost()
    void gterm.setTheme(toGhosttyTheme((terminalTheme.get() ?? XTERM_THEME) as typeof XTERM_THEME)).catch(() => {})
  })
  const offFontSize = terminalFontSize.subscribe(() => {
    void gterm.setFont({ sizePx: termFontSize() }).catch(() => {})
  })
  const offFontFamily = terminalFontFamily.subscribe(() => {
    const next = terminalFontFamily.get() ?? FONT_FAMILY
    loadFontsFor(next)
    void gterm.setFont({ family: next }).catch(() => {})
  })
  const offPrefs = prefsStore.subscribe(() => {
    const nextLook = termLook()
    gterm.setScrollbackLines(termScrollbackRows())
    gterm.setDefaultCursor(nextLook.cursorStyle, nextLook.cursorBlink)
    void gterm
      .setFont({
        lineHeight: nextLook.lineHeight,
        letterSpacingPx: nextLook.letterSpacing,
        weight: prefsStore.get().prefs.termFontWeight,
      })
      .catch(() => {})
  })

  let lastScrolled = -1
  const offViewport = gterm.on("viewportChange", ({ state }) => {
    lastState = state
    const back = Math.max(0, state.scrollbackRows - state.viewportY)
    if (back !== lastScrolled) {
      lastScrolled = back
      o.onScrolled(back)
    }
  })

  const offSelection = gterm.on("selectionChange", () => {
    void gterm
      .getSelection()
      .then((text) => {
        if (disposed) return
        cachedSelection = text
        for (const fn of selectionListeners) fn()
      })
      .catch(() => {})
  })

  const onCopyKey = (e: KeyboardEvent) => {
    const isMacCopy = e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === "c"
    const isLinuxCopy = e.ctrlKey && e.shiftKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === "c"
    if ((isMacCopy || isLinuxCopy) && cachedSelection.length > 0) {
      e.preventDefault()
      e.stopPropagation()
      void o.copyText(cachedSelection)
    }
  }
  el.addEventListener("keydown", onCopyKey, { capture: true })

  const revealSlider = () => markScrolling(el)
  el.addEventListener("wheel", revealSlider, { capture: true, passive: true })
  el.addEventListener("touchmove", revealSlider, { capture: true, passive: true })

  const textarea = gterm.element.querySelector("textarea")
  const focused = () => {
    activeStream.set(stream)
    claimSize()
    o.onFocusChange(true)
  }
  const blurred = () => o.onFocusChange(false)
  textarea?.addEventListener("focus", focused)
  textarea?.addEventListener("blur", blurred)

  const facade = {
    get cols() {
      return gterm.geometry.cols
    },
    get rows() {
      return gterm.geometry.rows
    },
    get element() {
      return gterm.element
    },
    get textarea() {
      return textarea ?? undefined
    },
    get modes() {
      return {
        applicationCursorKeysMode: lastState?.modes?.applicationCursorKeysMode ?? false,
        bracketedPasteMode: lastState?.modes?.bracketedPasteMode ?? false,
        mouseTrackingMode: lastState?.modes?.mouseTrackingMode ?? "none",
      }
    },
    focus: () => gterm.focus(),
    blur: () => gterm.blur(),
    refresh: () => {},
    input: (data: string) => {
      replies.forward(data)
    },
    paste: (data: string) => gterm.paste(data),
    hasSelection: () => cachedSelection.length > 0,
    getSelection: () => cachedSelection,
    clearSelection: () => {
      cachedSelection = ""
      gterm.clearSelection()
      for (const fn of selectionListeners) fn()
    },
    onSelectionChange: (cb: () => void) => {
      selectionListeners.add(cb)
      return { dispose: () => selectionListeners.delete(cb) }
    },
    scrollLines: (lines: number) => gterm.scrollLines(lines),
    scrollToTop: () => gterm.scrollToTop(),
    scrollToBottom: () => gterm.scrollToBottom(),
    dispose: () => gterm.dispose(),
  } as unknown as Terminal

  return {
    term: facade,
    stream: expected,
    scrollLines: (lines) => gterm.scrollLines(lines),
    scrollToTop: () => gterm.scrollToTop(),
    scrollToBottom: () => gterm.scrollToBottom(),
    armCtrl: (onUsed) => {
      ctrlNext = onUsed
    },
    reattach: attach,
    snapshot: () => "",
    rest: () => {},
    wake: () => {
      gterm.fit()
    },
    dispose() {
      disposed = true
      observer.disconnect()
      offMoving()
      offTheme()
      offFontSize()
      offFontFamily()
      offPrefs()
      offViewport.dispose()
      offSelection.dispose()
      offInput.dispose()
      offResize.dispose()
      el.removeEventListener("keydown", onCopyKey, { capture: true })
      el.removeEventListener("wheel", revealSlider, { capture: true })
      el.removeEventListener("touchmove", revealSlider, { capture: true })
      textarea?.removeEventListener("focus", focused)
      textarea?.removeEventListener("blur", blurred)
      if (resizeTimer !== null) window.clearTimeout(resizeTimer)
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
      gterm.dispose()
    },
  }
}
