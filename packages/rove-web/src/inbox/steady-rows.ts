import { type RefObject, useEffect, useLayoutEffect, useRef } from "react"

const ROW = "[data-inbox-row]"

interface Seen {
  current: { readonly key: string; readonly top: number } | null
}

function note(list: Element, seen: Seen): void {
  const edge = list.getBoundingClientRect().top
  const first = [...list.querySelectorAll<HTMLElement>(ROW)].find((row) => row.getBoundingClientRect().bottom > edge)
  seen.current = first ? { key: first.dataset.inboxRow ?? "", top: first.getBoundingClientRect().top } : null
}

export function useSteadyRows(root: RefObject<HTMLElement | null>, keys: string): void {
  const seen = useRef<Seen["current"]>(null)
  useEffect(() => {
    const el = root.current
    if (!el) return
    const onScroll = (e: Event) =>
      e.target instanceof Element && e.target.matches("[data-phone-list]") && note(e.target, seen)
    el.addEventListener("scroll", onScroll, { capture: true, passive: true })
    return () => el.removeEventListener("scroll", onScroll, { capture: true })
  }, [root])
  // biome-ignore lint/correctness/useExhaustiveDependencies: keys is the trigger
  useLayoutEffect(() => {
    const list = root.current?.querySelector<HTMLElement>("[data-phone-list]")
    const was = seen.current
    if (!list || !was || list.scrollTop > -1) return
    const row = [...list.querySelectorAll<HTMLElement>(ROW)].find((el) => el.dataset.inboxRow === was.key)
    if (!row) return
    list.scrollTop += row.getBoundingClientRect().top - was.top
    note(list, seen)
  }, [keys])
}
