import { type Ref, type RefCallback, type RefObject, useCallback, useEffect, useLayoutEffect, useRef } from "react"

export const GROW = "max-h-(--field-max) transition-[height] duration-140 ease-snap motion-reduce:transition-none"
export const GROW_MS = 140

function fit(el: HTMLTextAreaElement, animate: boolean): void {
  const s = el.style
  if (!el.offsetParent) return void s.removeProperty("height")
  const from = el.offsetHeight
  const top = el.getBoundingClientRect().top
  const scroll = el.scrollTop
  s.transition = "none"
  s.height = "auto"
  const edges = el.offsetHeight - el.clientHeight
  if (el.value) s.height = `${Math.max(el.getBoundingClientRect().height, el.scrollHeight + edges)}px`
  const to = el.offsetHeight
  const capped = !!el.value && el.scrollHeight > el.clientHeight + 1
  s.overflowY = capped ? "" : "hidden"
  const rises = Math.abs(el.getBoundingClientRect().top - top) > 0.5
  if (animate && to !== from) {
    s.height = `${from}px`
    el.scrollTop = rises || capped ? scroll : 0
    void el.offsetHeight
    s.transition = ""
    s.height = `${to}px`
    return
  }
  s.transition = ""
  el.scrollTop = scroll
}

export function useGrow(value: string, ref?: Ref<HTMLTextAreaElement>): RefCallback<HTMLTextAreaElement> {
  const own = useRef<HTMLTextAreaElement | null>(null)
  const shown = useRef(false)
  // biome-ignore lint/correctness/useExhaustiveDependencies: the text is what changes the height.
  useLayoutEffect(() => {
    if (own.current) fit(own.current, shown.current)
    shown.current = true
  }, [value])
  useEffect(() => {
    const refit = () => own.current && fit(own.current, false)
    const vv = window.visualViewport
    window.addEventListener("resize", refit)
    vv?.addEventListener("resize", refit)
    return () => {
      window.removeEventListener("resize", refit)
      vv?.removeEventListener("resize", refit)
    }
  }, [])
  const held = useRef(ref)
  held.current = ref
  return useCallback((el) => {
    own.current = el
    const outer = held.current
    if (typeof outer === "function") outer(el)
    else if (outer) outer.current = el
  }, [])
}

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
