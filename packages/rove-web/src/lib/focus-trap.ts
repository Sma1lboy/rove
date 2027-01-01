const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

function focusables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.tabIndex >= 0 && el.offsetParent !== null)
}

const MODAL = '.overlay:not(.is-leaving), dialog[aria-modal="true"]'
const COVER = `${MODAL}, [role="menu"]`
const BEHIND = ".workspace, .side-panel, .rail"

const drawn = (el: Element): boolean => el.getClientRects().length > 0

export const inSight = (el: Element): boolean => drawn(el) && getComputedStyle(el).visibility !== "hidden"

export const covered = (): boolean => [...document.querySelectorAll(COVER)].some(drawn)

export function focusIsLoose(el: Element | null = document.activeElement): boolean {
  if (!el || el === document.body || el === document.documentElement) return true
  return el.closest(".overlay.is-leaving, dialog") !== null || !inSight(el)
}

export function onceUncovered(run: () => void): () => void {
  let frame = 0
  const look = () => {
    if (frame || covered()) return
    frame = requestAnimationFrame(() => {
      frame = 0
      if (covered()) return
      watch.disconnect()
      run()
    })
  }
  const watch = new MutationObserver(look)
  watch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] })
  look()
  return () => {
    watch.disconnect()
    cancelAnimationFrame(frame)
  }
}

const topModal = (): HTMLElement | undefined => [...document.querySelectorAll<HTMLElement>(MODAL)].filter(drawn).at(-1)

const isBehind = (el: Element | null): boolean => !!el?.closest(BEHIND) && !el.closest(MODAL)

export function holdDialogFocus(): void {
  let last: HTMLElement | null = null
  document.addEventListener("focusin", ({ target }) => {
    if (!(target instanceof HTMLElement)) return
    if (topModal()?.contains(target)) last = target
    if (!isBehind(target)) return
    requestAnimationFrame(() => {
      const modal = topModal()
      if (!modal || modal.dataset.yieldsFocus !== undefined || !isBehind(document.activeElement)) return
      const back = last?.isConnected && modal.contains(last) ? last : modal.querySelector<HTMLElement>("dialog")
      ;(back ?? modal).focus({ preventScroll: true })
    })
  })
}

export function trapDialogFocus(): void {
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Tab" || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return
    const overlay = [...document.querySelectorAll<HTMLElement>(".overlay:not(.is-leaving)")].at(-1)
    if (!overlay) return
    const stops = focusables(overlay)
    if (stops.length === 0) return
    const active = document.activeElement
    const inside = active instanceof HTMLElement && overlay.contains(active)
    const after = (el: HTMLElement) =>
      inside && !!(active.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)
    const before = (el: HTMLElement) =>
      inside && !!(active.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING)
    const next = e.shiftKey ? (stops.filter(before).at(-1) ?? stops.at(-1)) : (stops.find(after) ?? stops[0])
    e.preventDefault()
    next?.focus()
  })
}
