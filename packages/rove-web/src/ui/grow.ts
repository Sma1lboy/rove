import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef } from "react"

export { GROW, GROW_MS, useGrow } from "@sma1lboy/rove-ui/grow.ts"

export function useKeyboardScroll(trigger: unknown): RefObject<HTMLDivElement | null> {
  const scroller = useRef<HTMLDivElement>(null)
  const pin = useCallback(() => {
    const el = scroller.current
    if (el && document.documentElement.hasAttribute("data-keyboard")) el.scrollTop = el.scrollHeight
  }, [])
  // biome-ignore lint/correctness/useExhaustiveDependencies: keep the composer card in view as content grows under the keyboard.
  useLayoutEffect(pin, [pin, trigger])
  useEffect(() => {
    const el = scroller.current
    const vv = window.visualViewport
    vv?.addEventListener("resize", pin)
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(pin) : null
    if (el && ro) {
      ro.observe(el)
      if (el.lastElementChild) ro.observe(el.lastElementChild)
    }
    return () => {
      vv?.removeEventListener("resize", pin)
      ro?.disconnect()
    }
  }, [pin])
  return scroller
}
