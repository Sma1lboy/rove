import { useEffect, useLayoutEffect, useRef } from "react"

function fit(bar: HTMLElement | null): void {
  const left = bar?.firstElementChild
  if (!bar || !left) return
  delete bar.dataset.tight
  if (getComputedStyle(bar).flexDirection === "column") return
  if (left.scrollWidth > left.clientWidth) bar.dataset.tight = ""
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
