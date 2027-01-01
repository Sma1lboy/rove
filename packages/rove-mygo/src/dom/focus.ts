const G = globalThis as any
const FOCUSABLE = /^(button|input|textarea|select|a|summary|iframe)$/

export const tabIndexOf = (el: any): number =>
  el.at.has("tabindex") ? +el.at.get("tabindex") : FOCUSABLE.test(el.localName) ? 0 : -1

export const canFocus = (el: any): boolean =>
  (tabIndexOf(el) >= 0 || el.at.has("tabindex")) && !el.at.has("disabled") && el.isConnected && !el.closest("[inert]")

export function tabStops(root: any): any[] {
  const stops: any[] = []
  const walk = (parent: any) => {
    for (let c = parent.firstElementChild; c; c = c.nextElementSibling) {
      if (c.C?.display === "none" || c.at.has("inert")) continue
      if (tabIndexOf(c) >= 0 && canFocus(c) && c.C?.inh.v.visibility !== "hidden") stops.push(c)
      walk(c)
    }
  }
  walk(root)
  const ordered = stops.filter((el) => tabIndexOf(el) > 0).sort((a, b) => tabIndexOf(a) - tabIndexOf(b))
  return [...ordered, ...stops.filter((el) => tabIndexOf(el) === 0)]
}

export function moveFocus(el: any) {
  const document = G.document
  const was = document.active
  if (was === el) return
  document.active = el
  const Focus = G.FocusEvent
  if (was) {
    was.dispatchEvent(new Focus("blur", { relatedTarget: el }))
    was.dispatchEvent(new Focus("focusout", { bubbles: true, relatedTarget: el }))
  }
  if (el && document.active === el) {
    el.dispatchEvent(new Focus("focus", { relatedTarget: was }))
    el.dispatchEvent(new Focus("focusin", { bubbles: true, relatedTarget: was }))
  }
}
