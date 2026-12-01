import { ClipboardAddon } from "@xterm/addon-clipboard"
import { Unicode11Addon } from "@xterm/addon-unicode11"
import { WebLinksAddon } from "@xterm/addon-web-links"
import { Terminal } from "@xterm/xterm"
import "@xterm/xterm/css/xterm.css"
import {
  loadTerminalRenderer,
  type TerminalRendererMode,
} from "./terminal-renderer.ts"

const CLAUDE_XTERM_THEME = {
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
} as const

const TERMINAL_FONT_FAMILY =
  '"JetBrains Mono", "JetBrainsMono Nerd Font", "MesloLGS NF", "Symbols Nerd Font Mono", "SF Mono", ui-monospace, Menlo, monospace'

const TERMINAL_FONT_FAMILIES = [
  '"JetBrains Mono"',
  '"JetBrainsMono Nerd Font"',
  '"MesloLGS NF"',
  '"Symbols Nerd Font Mono"',
] as const

export async function loadTerminalFont(): Promise<void> {
  if (!("fonts" in document)) return
  await Promise.allSettled(
    TERMINAL_FONT_FAMILIES.map((family) =>
      document.fonts.load(`12px ${family}`),
    ),
  )
  try {
    await document.fonts.ready
  } catch {}
}

export type HarnessTerminalOptions = {
  renderer: TerminalRendererMode
  transparent: boolean
  hostBackground?: string
  cursorBlink: boolean
  fontScale?: number
}

export function openHarnessTerminal(
  el: HTMLElement,
  {
    renderer,
    transparent,
    hostBackground,
    cursorBlink,
    fontScale = 1,
  }: HarnessTerminalOptions,
): Terminal {
  const term = new Terminal({
    theme: transparent
      ? {
          ...CLAUDE_XTERM_THEME,
          background: hostBackground ?? "rgba(0,0,0,0.01)",
        }
      : CLAUDE_XTERM_THEME,
    allowTransparency: transparent,
    fontFamily: TERMINAL_FONT_FAMILY,
    fontSize: 12 * fontScale,
    cursorBlink,
    allowProposedApi: true,
    scrollback: 5000,
  })
  term.loadAddon(new Unicode11Addon())
  term.unicode.activeVersion = "11"
  term.loadAddon(new ClipboardAddon())
  term.loadAddon(new WebLinksAddon())
  term.open(el)
  el.addEventListener("contextmenu", (event) => event.preventDefault())
  loadTerminalRenderer(term, renderer, transparent)
  return term
}
