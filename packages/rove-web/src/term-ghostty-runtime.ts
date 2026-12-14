import callbacksWasmUrl from "@gespenst/core/ghostty-callbacks.wasm?url"
import ghosttyWasmUrl from "@gespenst/core/ghostty-vt.wasm?url"
import { type TerminalBufferState, type TerminalTheme, preloadGhostty } from "@gespenst/core/headless"
import type { Terminal } from "@xterm/xterm"
import type { BridgeClient } from "./bridge.ts"
import { whenBundledFontReady } from "./bundled-fonts.ts"
import type { GhosttyTerminal } from "./ghostty/terminal.ts"
import { terminalFontFamily, terminalFontSize, terminalTheme } from "./prefs-theme.ts"
import { prefsStore } from "./prefs.ts"
import { termScrollbackRows } from "./term-engine.ts"
import { FONT_FAMILY, XTERM_THEME, termFontSize, termLook } from "./term-look.ts"
import { withExtendedAnsi } from "./term-palette.ts"
import { preloadWorkerFonts, syncWorkerFonts } from "./term-worker-fonts.ts"

const RIS = new Uint8Array([0x1b, 0x63])

export function withReset(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(RIS.length + bytes.length)
  out.set(RIS)
  out.set(bytes, RIS.length)
  return out
}

export function toGhosttyTheme(theme: typeof XTERM_THEME): TerminalTheme {
  return withExtendedAnsi({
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
  })
}

let compiledWasm: Promise<{ readonly wasm: WebAssembly.Module; readonly callbacksWasm: WebAssembly.Module }> | null =
  null

export function preloadGhosttyRuntime(): Promise<{
  readonly wasm: WebAssembly.Module
  readonly callbacksWasm: WebAssembly.Module
}> {
  if (!compiledWasm) {
    const wasmUrl = new URL(ghosttyWasmUrl, window.location.href)
    const callbacksUrl = new URL(callbacksWasmUrl, window.location.href)
    compiledWasm = Promise.all([preloadGhostty(wasmUrl), preloadGhostty(callbacksUrl)])
      .then(([wasm, callbacksWasm]) => {
        void preloadWorkerFonts(terminalFontFamily.get() ?? FONT_FAMILY, prefsStore.get().prefs.termFontWeight)
        return { wasm, callbacksWasm }
      })
      .catch((err) => {
        compiledWasm = null
        throw err
      })
  } else {
    void compiledWasm.then(() =>
      preloadWorkerFonts(terminalFontFamily.get() ?? FONT_FAMILY, prefsStore.get().prefs.termFontWeight),
    )
  }
  return compiledWasm
}

export function paintGhosttyHost(el: HTMLElement): void {
  const current = (terminalTheme.get() ?? XTERM_THEME) as typeof XTERM_THEME
  const bg = current.background ?? ""
  const fg = current.foreground ?? ""
  el.style.backgroundColor = bg
  el.style.setProperty("--gespenst-terminal-background", bg)
  el.style.setProperty("--gespenst-terminal-foreground", fg)
}

export function repaintGhostty(gterm: GhosttyTerminal): void {
  gterm.repaint()
}

export interface GhosttyFacadeDeps {
  readonly gterm: GhosttyTerminal
  readonly textarea: HTMLTextAreaElement | null
  readonly getState: () => TerminalBufferState | null
  readonly getSelection: () => string
  readonly clearSelection: () => void
  readonly onSelectionChange: (cb: () => void) => { dispose(): void }
  readonly onData: (cb: (data: string) => void) => { dispose(): void }
  readonly input: (data: string) => void
  readonly paste: (data: string) => void
  readonly refresh: () => void
}

export function createGhosttyFacade(d: GhosttyFacadeDeps): Terminal {
  return {
    get cols() {
      return d.gterm.geometry.cols
    },
    get rows() {
      return d.gterm.geometry.rows
    },
    get element() {
      return d.gterm.element
    },
    get textarea() {
      return d.textarea ?? undefined
    },
    get modes() {
      const m = d.getState()?.modes
      return {
        applicationCursorKeysMode: m?.applicationCursorKeysMode ?? false,
        bracketedPasteMode: m?.bracketedPasteMode ?? false,
        mouseTrackingMode: m?.mouseTrackingMode ?? "none",
      }
    },
    focus: () => d.gterm.focus(),
    blur: () => d.gterm.blur(),
    refresh: d.refresh,
    input: d.input,
    paste: d.paste,
    onData: d.onData,
    hasSelection: () => d.getSelection().length > 0,
    getSelection: d.getSelection,
    clearSelection: d.clearSelection,
    onSelectionChange: d.onSelectionChange,
    scrollLines: (lines: number) => d.gterm.scrollLines(lines),
    scrollToTop: () => d.gterm.scrollToTop(),
    scrollToBottom: () => d.gterm.scrollToBottom(),
    dispose: () => d.gterm.dispose(),
  } as unknown as Terminal
}

const attachments = new WeakMap<BridgeClient, Map<string, { owners: number; attached: boolean }>>()

export function claimGhosttyStream(client: BridgeClient, stream: string) {
  let owned = attachments.get(client)
  if (!owned) {
    owned = new Map()
    attachments.set(client, owned)
  }
  const entry = owned.get(stream) ?? { owners: 0, attached: false }
  entry.owners++
  owned.set(stream, entry)
  const detach = () => void client.request("term.detach", { stream }).catch(() => {})
  return {
    markAttached() {
      const current = owned.get(stream)
      if (current) current.attached = true
      else detach()
    },
    release() {
      entry.owners--
      if (entry.owners === 0) {
        owned.delete(stream)
        if (entry.attached) detach()
      }
    },
  }
}

export function bindGhosttyAppearance(
  el: HTMLElement,
  gterm: GhosttyTerminal,
  isDisposed: () => boolean,
  onThemeChange: () => void,
): () => void {
  const loadedFonts = new Set<string>()
  const loadFontsFor = (family: string) => {
    const ready = whenBundledFontReady(family)
    const run = () => {
      if (isDisposed()) return
      void syncWorkerFonts(gterm, family, loadedFonts, prefsStore.get().prefs.termFontWeight).then((changed) => {
        if (isDisposed() || !changed) return
        void gterm
          .setFont({ family })
          .then(() => {
            if (!isDisposed()) repaintGhostty(gterm)
          })
          .catch(() => {})
      })
    }
    if (ready) void ready.then(run)
    else run()
  }
  paintGhosttyHost(el)
  loadFontsFor(terminalFontFamily.get() ?? FONT_FAMILY)
  void document.fonts?.ready.then(() => {
    if (!isDisposed()) repaintGhostty(gterm)
  })

  const offTheme = terminalTheme.subscribe(() => {
    paintGhosttyHost(el)
    void gterm.setTheme(toGhosttyTheme((terminalTheme.get() ?? XTERM_THEME) as typeof XTERM_THEME)).catch(() => {})
    onThemeChange()
  })
  const offFontSize = terminalFontSize.subscribe(() => {
    void gterm
      .setFont({ sizePx: termFontSize() })
      .then(() => {
        if (!isDisposed()) repaintGhostty(gterm)
      })
      .catch(() => {})
  })
  const offFontFamily = terminalFontFamily.subscribe(() => {
    const next = terminalFontFamily.get() ?? FONT_FAMILY
    loadFontsFor(next)
    void gterm
      .setFont({ family: next })
      .then(() => {
        if (!isDisposed()) repaintGhostty(gterm)
      })
      .catch(() => {})
  })
  const offPrefs = prefsStore.subscribe(() => {
    const nextLook = termLook()
    gterm.setScrollbackLines(termScrollbackRows())
    gterm.setDefaultCursor(nextLook.cursorStyle, nextLook.cursorBlink)
    gterm.setLigatures(prefsStore.get().prefs.fontLigatures)
    void gterm
      .setFont({
        lineHeight: nextLook.lineHeight,
        letterSpacingPx: nextLook.letterSpacing,
        weight: prefsStore.get().prefs.termFontWeight,
      })
      .then(() => {
        if (!isDisposed()) repaintGhostty(gterm)
      })
      .catch(() => {})
  })
  return () => {
    offTheme()
    offFontSize()
    offFontFamily()
    offPrefs()
  }
}
