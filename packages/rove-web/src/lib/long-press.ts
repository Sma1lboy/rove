import { TERMINAL } from "../terminal/xterm/term-focus.ts"

const HOLD_MS = 500
const SLOP_PX = 10
const NATIVE = `input, textarea, select, [contenteditable], ${TERMINAL}`
/** Chat text: a hold there is the system's, to select words. */
const WORDS = "[data-quote-to]"
const RELEASE = ["mousedown", "mouseup", "click", "contextmenu"] as const

export function longPressOpensMenus(): void {
  let onWords = false
  let press: { timer: number; x: number; y: number; native: boolean } | null = null
  const cancel = () => {
    if (press) window.clearTimeout(press.timer)
    press = null
  }
  const swallowRelease = () => {
    const swallow = (e: Event) => {
      e.preventDefault()
      e.stopPropagation()
    }
    const forget = () => {
      for (const type of RELEASE) document.removeEventListener(type, swallow, true)
      document.removeEventListener("pointerdown", forget, true)
      document.removeEventListener("keydown", forget, true)
    }
    for (const type of RELEASE) document.addEventListener(type, swallow, true)
    document.addEventListener("pointerdown", forget, true)
    document.addEventListener("keydown", forget, true)
  }
  document.addEventListener(
    "pointerdown",
    (e) => {
      cancel()
      onWords = false
      if (e.pointerType !== "touch" || !(e.target instanceof Element) || e.target.closest(NATIVE)) return
      onWords = e.target.closest(WORDS) !== null
      if (onWords) return
      const target = e.target
      const state = {
        x: e.clientX,
        y: e.clientY,
        native: false,
        timer: window.setTimeout(() => {
          press = null
          if (state.native || !target.isConnected) return
          target.dispatchEvent(
            new MouseEvent("contextmenu", {
              bubbles: true,
              cancelable: true,
              clientX: state.x,
              clientY: state.y,
              button: 2,
            }),
          )
          swallowRelease()
        }, HOLD_MS),
      }
      press = state
    },
    true,
  )
  document.addEventListener(
    "pointermove",
    (e) => {
      if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > SLOP_PX) cancel()
    },
    true,
  )
  document.addEventListener("pointerup", cancel, true)
  document.addEventListener("pointercancel", cancel, true)
  document.addEventListener(
    "contextmenu",
    (e) => {
      if (onWords) e.stopPropagation()
      if (press && e.isTrusted) press.native = true
    },
    true,
  )
}
