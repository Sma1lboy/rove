import { type CyclePaneId, nextFocusedPane } from "@sma1lboy/rove-client/keys/keybinding-gates.ts"
import { isTouch } from "../keys/key-hints.ts"
import { focusIsLoose } from "../lib/focus-trap.ts"
import { TERMINAL_INPUT } from "../terminal/xterm/term-focus.ts"
import { dialog, menu, newSession, page } from "../ui.ts"

const ACTIVE_TERMINAL = `.split-leaf.is-active :is(${TERMINAL_INPUT})`
const ACTIVE_COMPOSER = '[data-tp-region="workspace"] form[data-composer] textarea'

const SIDE = ".side-panel:not([aria-hidden])"
const HELD = "[data-block-focused]"

const PANES: Record<CyclePaneId, readonly [string, string]> = {
  sidebar: [".rail", ".rail"],
  files: [SIDE, `${SIDE} .side-view:not([hidden]) :is([tabindex='0'], input)`],
  workspace: [".workspace", ACTIVE_TERMINAL],
}

const held = <T extends Element>(shown: readonly T[]): T | null =>
  shown.find((el) => el.closest(HELD)) ?? shown[0] ?? null

export function shownTerminalInput(): HTMLTextAreaElement | null {
  return held(
    [...document.querySelectorAll<HTMLTextAreaElement>(ACTIVE_TERMINAL)].filter((input) => {
      const stream = input.closest("[data-stream]")
      return !!stream?.getClientRects().length && getComputedStyle(stream).visibility !== "hidden"
    }),
  )
}

function shownComposer(): HTMLTextAreaElement | null {
  return held(
    [...document.querySelectorAll<HTMLTextAreaElement>(ACTIVE_COMPOSER)].filter(
      (field) => field.getClientRects().length > 0 && !field.disabled && !field.closest("[aria-hidden='true']"),
    ),
  )
}

export function focusActiveTerminal(): boolean {
  const input = shownTerminalInput()
  input?.focus()
  return input !== null
}

export function focusActiveWorkspace(): boolean {
  const input = shownTerminalInput()
  const composer = shownComposer()
  if (input && (input.closest(HELD) || !composer?.closest(HELD))) {
    input.focus()
    return true
  }
  if (!composer) return false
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
    if (focusIsLoose()) focusActiveWorkspace()
  })
}

export function focusPane(delta: 1 | -1): void {
  const order = Object.keys(PANES) as CyclePaneId[]
  const current = order.find((pane) => document.activeElement?.closest(PANES[pane][0])) ?? "sidebar"
  const next = nextFocusedPane(current, delta, { filesVisible: document.querySelector(PANES.files[0]) !== null })
  if (next === "workspace") focusActiveWorkspace()
  else if (next) document.querySelector<HTMLElement>(PANES[next][1])?.focus()
}
