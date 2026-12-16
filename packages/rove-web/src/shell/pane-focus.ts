import { type CyclePaneId, nextFocusedPane } from "@sma1lboy/rove-client/keys/keybinding-gates.ts"
import { TERMINAL_INPUT } from "../terminal/xterm/term-focus.ts"

const ACTIVE_TERMINAL = `.split-leaf.is-active :is(${TERMINAL_INPUT})`

const PANES: Record<CyclePaneId, readonly [string, string]> = {
  sidebar: [".rail", ".rail"],
  workspace: [".workspace", ACTIVE_TERMINAL],
  files: [".side-panel", ".side-view:not([hidden]) :is([tabindex='0'], input)"],
}

export function shownTerminalInput(): HTMLTextAreaElement | null {
  for (const input of document.querySelectorAll<HTMLTextAreaElement>(ACTIVE_TERMINAL)) {
    const stream = input.closest("[data-stream]")
    if (stream?.getClientRects().length && getComputedStyle(stream).visibility !== "hidden") return input
  }
  return null
}

export function focusActiveTerminal(): boolean {
  const input = shownTerminalInput()
  input?.focus()
  return input !== null
}

export function focusPane(delta: 1 | -1): void {
  const order = Object.keys(PANES) as CyclePaneId[]
  const current = order.find((pane) => document.activeElement?.closest(PANES[pane][0])) ?? "sidebar"
  const next = nextFocusedPane(current, delta, { filesVisible: document.querySelector(PANES.files[0]) !== null })
  if (next) document.querySelector<HTMLElement>(PANES[next][1])?.focus()
}
