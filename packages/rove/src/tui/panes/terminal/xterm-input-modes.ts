import type { Terminal as XtermHeadless } from "@xterm/headless"
import { type MouseTransition, type TerminalInputModes, encodeMouseButton, encodeWheel } from "./keys-pure"

export type XtermModeSource = Pick<XtermHeadless, "modes" | "buffer">

export function readInputModes(term: XtermModeSource): TerminalInputModes {
  try {
    return {
      applicationCursorKeys: term.modes.applicationCursorKeysMode === true,
      applicationKeypad: term.modes.applicationKeypadMode === true,
    }
  } catch {
    return { applicationCursorKeys: false, applicationKeypad: false }
  }
}

export function appOwnsMouse(term: XtermModeSource): boolean {
  try {
    return term.modes.mouseTrackingMode !== "none"
  } catch {
    return false
  }
}

export function wheelSequence(
  term: XtermModeSource,
  direction: "up" | "down",
  col: number,
  row: number,
  shift = false,
): string | null {
  try {
    return encodeWheel(
      {
        mouseTracking: term.modes.mouseTrackingMode !== "none",
        applicationCursorKeys: term.modes.applicationCursorKeysMode === true,
        alternateScreen: term.buffer.active.type === "alternate",
      },
      direction,
      col,
      row,
      shift,
    )
  } catch {
    return null
  }
}

export function mouseButtonSequence(
  term: XtermModeSource,
  kind: MouseTransition,
  button: 0 | 1 | 2,
  col: number,
  row: number,
  modifiers?: { shift?: boolean; alt?: boolean; ctrl?: boolean },
): string | null {
  try {
    return encodeMouseButton({ mouseTracking: term.modes.mouseTrackingMode }, kind, button, col, row, modifiers)
  } catch {
    return null
  }
}
