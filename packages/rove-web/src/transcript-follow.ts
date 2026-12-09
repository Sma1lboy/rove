import { type RefObject, useLayoutEffect } from "react"

export function useThreadFollowsGrowth(
  thread: RefObject<HTMLDivElement | null>,
  float: RefObject<HTMLDivElement | null>,
  pinned: RefObject<boolean>,
  shown: boolean,
): void {
  useLayoutEffect(() => {
    const over = float.current
    const list = thread.current
    if (!shown || !over || !list) return
    const fit = () => {
      list.style.paddingBottom = `${over.offsetHeight}px`
      if (pinned.current) list.scrollTop = list.scrollHeight
    }
    const watchSizes = new ResizeObserver(fit)
    watchSizes.observe(over)
    for (const child of list.children) watchSizes.observe(child)
    const watchNewChildren = new MutationObserver((changes) => {
      for (const change of changes)
        for (const node of change.addedNodes) if (node instanceof Element) watchSizes.observe(node)
    })
    watchNewChildren.observe(list, { childList: true })
    list.addEventListener("toggle", fit, true)
    fit()
    return () => {
      watchNewChildren.disconnect()
      watchSizes.disconnect()
      list.removeEventListener("toggle", fit, true)
    }
  }, [shown, thread, float, pinned])
}

export function staysPinned(el: HTMLElement, pinned: boolean, lastTop: number, edge: number): boolean {
  const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < edge
  const movedUp = el.scrollTop < lastTop
  return atBottom || (pinned && !movedUp)
}
