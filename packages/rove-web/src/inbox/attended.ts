import { macHost } from "../desktop/mac-host.ts"
import { isTouch } from "../keys/key-hints.ts"
import { focusedTerm } from "../terminal/term-control.ts"

export const WINDOW_FOCUS_EVENT = "rove-window-focus"

const FRAME_POLL_MS = 1000

export function attended(): boolean {
  if (typeof document === "undefined") return true
  if (document.visibilityState === "hidden") return false
  const shell = document.documentElement?.dataset?.windowFocused
  if (shell) return shell === "true"
  if (isTouch() || typeof document.hasFocus !== "function") return true
  return document.hasFocus() || (macHost !== undefined && focusedTerm.get() !== null)
}

export function onAttended(changed: () => void): () => void {
  if (typeof window === "undefined" || typeof window.addEventListener !== "function") return () => {}
  let inFrame: ReturnType<typeof setInterval> | undefined
  const look = () => {
    clearInterval(inFrame)
    inFrame = document.activeElement?.tagName === "IFRAME" ? setInterval(changed, FRAME_POLL_MS) : undefined
    changed()
  }
  let soon: ReturnType<typeof setTimeout> | undefined
  const later = () => {
    clearTimeout(soon)
    soon = setTimeout(look)
  }
  const events = ["focus", "blur", WINDOW_FOCUS_EVENT]
  for (const name of events) window.addEventListener(name, later)
  return () => {
    clearTimeout(soon)
    clearInterval(inFrame)
    for (const name of events) window.removeEventListener(name, later)
  }
}
