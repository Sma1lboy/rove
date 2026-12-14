import type { Terminal } from "@xterm/xterm"
import type { BridgeClient } from "./bridge.ts"
import { isNarrow, onNarrowChange } from "./layout.ts"
import { terminalFontFamily, terminalFontSize, terminalTheme } from "./prefs-theme.ts"
import { prefsStore } from "./prefs.ts"

export const termLook = () => {
  const p = prefsStore.get().prefs
  return {
    lineHeight: p.termLineHeight / 100,
    letterSpacing: p.termLetterSpacing,
    cursorStyle: p.termCursorStyle,
    cursorBlink: p.termCursorBlink,
  }
}

export const termFontSize = (): number => terminalFontSize.get() + (isNarrow() ? 1 : 0)

export const followFontSize = (term: Terminal, refit: () => void): (() => void) => {
  const resize = () => {
    if (term.options.fontSize === termFontSize()) return
    term.options.fontSize = termFontSize()
    refit()
  }
  const offNarrow = onNarrowChange(resize)
  const offSize = terminalFontSize.subscribe(resize)
  const offFont = terminalFontFamily.subscribe(() => {
    const next = terminalFontFamily.get() ?? FONT_FAMILY
    if (term.options.fontFamily !== next) {
      term.options.fontFamily = next
      refit()
    }
  })
  const offLook = prefsStore.subscribe(() => {
    const look = termLook()
    const moved = term.options.lineHeight !== look.lineHeight || term.options.letterSpacing !== look.letterSpacing
    Object.assign(term.options, look)
    if (moved) refit()
  })
  return () => {
    offNarrow()
    offSize()
    offFont()
    offLook()
  }
}

export const XTERM_THEME = {
  background: "#141413",
  foreground: "#eae7df",
  cursor: "#cc785c",
  cursorAccent: "#141413",
  selectionBackground: "#33312e",
  black: "#141413",
  red: "#ec6f74",
  green: "#9aca86",
  yellow: "#e8c96b",
  blue: "#61aaf2",
  magenta: "#9b87f5",
  cyan: "#d4967e",
  white: "#a9a39a",
  brightBlack: "#6b665f",
  brightRed: "#ec6f74",
  brightGreen: "#9aca86",
  brightYellow: "#e8c96b",
  brightBlue: "#61aaf2",
  brightMagenta: "#9b87f5",
  brightCyan: "#e0ab96",
  brightWhite: "#eae7df",
}

// The PTY host answers OSC 10/11 for the session and tells apps that asked (mode 2031) when this changes.
export const syncTermColors = (client: BridgeClient, stream: string): void => {
  const { foreground, background } = terminalTheme.get() ?? XTERM_THEME
  void client.request("term.colors", { stream, foreground, background }).catch(() => {})
}

export const NERD_SYMBOLS_FAMILY = "Rove Nerd Symbols"
export const TERMINAL_SYMBOLS_FAMILY = "Rove Terminal Symbols"
export const FONT_FAMILY = [
  '"JetBrains Mono"',
  `"${NERD_SYMBOLS_FAMILY}"`,
  '"SF Mono"',
  "Menlo",
  `"${TERMINAL_SYMBOLS_FAMILY}"`,
  "Consolas",
  "ui-monospace",
  "monospace",
].join(", ")
