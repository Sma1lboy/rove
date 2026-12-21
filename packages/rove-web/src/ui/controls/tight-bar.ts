import { useEffect, useLayoutEffect, useRef } from "react"

function fit(bar: HTMLElement | null): void {
  const left = bar?.firstElementChild
  if (!bar || !left) return
  delete bar.dataset.tight
  if (getComputedStyle(left).display === "contents" || getComputedStyle(bar).flexDirection === "column") return
  const end = left.nextElementSibling
  const name = bar.querySelector<HTMLElement>("[data-engine-name]")
  if (end && name) bar.dataset.measuring = ""
  const bounds = end?.getBoundingClientRect()
  const crowded =
    bounds && (bounds.top >= left.getBoundingClientRect().bottom || bounds.right > bar.getBoundingClientRect().right)
  const tight = crowded || left.scrollWidth > left.clientWidth || (name && name.scrollWidth > name.clientWidth)
  delete bar.dataset.measuring
  if (tight) bar.dataset.tight = ""
}

export function useTightBar() {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => fit(ref.current))
  useEffect(() => {
    const bar = ref.current
    if (!bar) return
    const watch = new ResizeObserver(() => fit(bar))
    watch.observe(bar)
    void document.fonts.ready.then(() => fit(bar))
    return () => watch.disconnect()
  }, [])
  return ref
}
