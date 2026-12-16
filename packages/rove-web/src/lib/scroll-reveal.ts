const REST_MS = 900
const timers = new WeakMap<Element, number>()

export function markScrolling(el: Element): void {
  el.setAttribute("data-scrolling", "")
  window.clearTimeout(timers.get(el))
  timers.set(
    el,
    window.setTimeout(() => el.removeAttribute("data-scrolling"), REST_MS),
  )
}

export function revealScrollbarsOnScroll(): void {
  document.addEventListener(
    "scroll",
    (event) => {
      const el = event.target instanceof Element ? event.target : document.scrollingElement
      if (el) markScrolling(el)
    },
    { capture: true, passive: true },
  )
}
