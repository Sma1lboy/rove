import { ClipboardAddon } from "@xterm/addon-clipboard"
import { Unicode11Addon } from "@xterm/addon-unicode11"
import { WebLinksAddon } from "@xterm/addon-web-links"
import { Terminal } from "@xterm/xterm"
import "@xterm/xterm/css/xterm.css"
import {
  DEFAULT_DARK_XTERM_THEME,
  type HarnessXtermTheme,
  wireColorSchemeProtocol,
} from "./harness-theme.ts"
import {
  loadTerminalRenderer,
  type TerminalRendererMode,
} from "./terminal-renderer.ts"

export { wireColorSchemeProtocol }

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
  } catch {
    return
  }
}

export type HarnessTerminalOptions = {
  renderer: TerminalRendererMode
  transparent: boolean
  hostBackground?: string
  terminalTheme?: Readonly<HarnessXtermTheme>
  cursorBlink: boolean
  fontScale?: number
}

export function buildTerminalTheme(
  base: Readonly<HarnessXtermTheme>,
  transparent: boolean,
  hostBackground?: string,
): HarnessXtermTheme {
  return transparent
    ? {
        ...base,
        background: hostBackground ?? "rgba(0,0,0,0.01)",
      }
    : { ...base }
}

export function openHarnessTerminal(
  el: HTMLElement,
  {
    renderer,
    transparent,
    hostBackground,
    terminalTheme = DEFAULT_DARK_XTERM_THEME,
    cursorBlink,
    fontScale = 1,
  }: HarnessTerminalOptions,
): Terminal {
  const term = new Terminal({
    theme: buildTerminalTheme(terminalTheme, transparent, hostBackground),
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
