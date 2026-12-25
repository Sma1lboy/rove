import { type RefObject, useEffect, useState } from "react"

export function useNear(
  el: RefObject<HTMLElement | null>,
  { margin, stay }: { readonly margin: number; readonly stay: boolean },
): boolean {
  const [near, setNear] = useState(false)
  useEffect(() => {
    if (!el.current || (near && stay)) return
    const watcher = new IntersectionObserver((seen) => setNear(seen.at(-1)?.isIntersecting === true), {
      root: el.current.closest("[data-notebook],[data-doc-text]"),
      rootMargin: `${margin}px 0px`,
    })
    watcher.observe(el.current)
    return () => watcher.disconnect()
  }, [el, margin, near, stay])
  return near
}
