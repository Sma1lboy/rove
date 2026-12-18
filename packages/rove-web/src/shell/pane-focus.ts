import { type CyclePaneId, nextFocusedPane } from "@sma1lboy/rove-client/keys/keybinding-gates.ts"
import { isTouch } from "../keys/key-hints.ts"
import { TERMINAL_INPUT } from "../terminal/xterm/term-focus.ts"
import { dialog, menu, newSession, page } from "../ui.ts"

const ACTIVE_TERMINAL = `.split-leaf.is-active :is(${TERMINAL_INPUT})`
const ACTIVE_COMPOSER = '[data-tp-region="workspace"] form[data-composer] textarea'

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

export function focusActiveWorkspace(): boolean {
  if (focusActiveTerminal()) return true
  const composer = document.querySelector<HTMLTextAreaElement>(ACTIVE_COMPOSER)
  if (!composer || !composer.getClientRects().length || composer.disabled) return false
  composer.focus({ preventScroll: true })
  if (composer.selectionStart === 0 && composer.selectionEnd === 0) {
    composer.setSelectionRange(composer.value.length, composer.value.length)
  }
  return true
}

export function scheduleWorkspaceFocus(): void {
  if (typeof window === "undefined" || isTouch()) return
  window.requestAnimationFrame(() => {
    if (dialog.get() !== null || menu.get() !== null || page.get() !== null || newSession.get() !== null) return
    const active = document.activeElement
    const loose =
      !active ||
      active === document.body ||
      active === document.documentElement ||
      active.closest(".overlay.is-leaving, dialog") !== null
    if (!loose) return
    focusActiveWorkspace()
  })
}

export function focusPane(delta: 1 | -1): void {
  const order = Object.keys(PANES) as CyclePaneId[]
  const current = order.find((pane) => document.activeElement?.closest(PANES[pane][0])) ?? "sidebar"
  const next = nextFocusedPane(current, delta, { filesVisible: document.querySelector(PANES.files[0]) !== null })
  if (next) document.querySelector<HTMLElement>(PANES[next][1])?.focus()
}
