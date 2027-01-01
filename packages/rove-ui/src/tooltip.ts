import { type Placement, autoUpdate, computePosition, flip, offset, shift } from "@floating-ui/dom"
import { isFocusFromKeyboard, sourceOf } from "@ui-sdk/core"

export const TIP =
  "pointer-events-none fixed top-0 left-0 z-60 max-w-80 rounded-item border-hairline border-border bg-secondary px-3 py-2 font-sans text-meta leading-4 font-medium whitespace-pre-line wrap-anywhere text-foreground shadow-popover transition-[opacity,translate,scale] duration-140 ease-arrive data-[side=top]:origin-bottom data-[side=bottom]:origin-top data-[side=left]:origin-right data-[side=right]:origin-left data-[open=true]:opacity-100 data-[open=true]:scale-100 data-[open=true]:translate-none data-[open=false]:opacity-0 data-[open=false]:scale-[0.97] data-[open=false]:duration-70 data-[open=false]:ease-in data-[open=false]:data-[side=top]:translate-y-1 data-[open=false]:data-[side=bottom]:-translate-y-1 data-[open=false]:data-[side=left]:translate-x-1 data-[open=false]:data-[side=right]:-translate-x-1 motion-reduce:transition-none"

const reducedMotion = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches

const SHOW_MS = 500
const WARM_MS = 400
const HIDE_MS = 70
const ID = "rove-tip"

let card: HTMLDivElement | null = null
let anchor: HTMLElement | null = null
let stopFollow: (() => void) | null = null
let timer: number | null = null
let hideTimer: number | null = null
let closedAt = 0
let seq = 0
let pressed: HTMLElement | null = null

export const cutTip = (text: string): { "data-tip": string; "data-tip-cut": string } => ({
  "data-tip": text,
  "data-tip-cut": "",
})

const isCut = (el: HTMLElement): boolean => el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight + 1

const cutsInside = (el: HTMLElement): boolean =>
  [...el.querySelectorAll<HTMLElement>("*")].some(
    (part) => part.scrollWidth > part.clientWidth && getComputedStyle(part).overflowX !== "visible",
  )

function alreadySaid(el: HTMLElement, tip: string): boolean {
  const said = el.textContent?.toLowerCase() ?? ""
  const words = tip.toLowerCase().split(/[\s/\\]+/)
  return said.trim() !== "" && words.every((word) => said.includes(word))
}

const ROWS = "li, button, a, [role=option]"
const ROW_HEIGHT = 80

function rowOf(el: HTMLElement): HTMLElement {
  const row = el.parentElement?.closest<HTMLElement>(ROWS)
  return row && row.offsetHeight <= ROW_HEIGHT ? row : el
}

function underRow(el: HTMLElement) {
  return {
    contextElement: el,
    getBoundingClientRect: () => {
      const { x, width } = el.getBoundingClientRect()
      const { y, height } = rowOf(el).getBoundingClientRect()
      return new DOMRect(x, y, width, height)
    },
  }
}

export const lastInputWasKey = (): boolean => sourceOf() === "keyboard"

function cardEl(): HTMLDivElement {
  if (card?.isConnected) return card
  card = document.createElement("div")
  card.id = ID
  card.setAttribute("role", "tooltip")
  card.className = TIP
  card.dataset.open = "false"
  card.hidden = true
  document.body.append(card)
  return card
}

function cancel(): void {
  if (timer !== null) window.clearTimeout(timer)
  timer = null
}

function cancelHide(): void {
  if (hideTimer !== null) window.clearTimeout(hideTimer)
  hideTimer = null
}

export function showTip(el: HTMLElement, text: string, placement: Placement = "top"): void {
  cancel()
  cancelHide()
  if (anchor) {
    stopFollow?.()
    stopFollow = null
    if (anchor.getAttribute("aria-describedby") === ID) anchor.removeAttribute("aria-describedby")
    anchor = null
  }
  const run = ++seq
  const tip = cardEl()
  const inPlace = !tip.hidden
  tip.textContent = text
  if (!inPlace) tip.dataset.open = "false"
  tip.hidden = false
  anchor = el
  el.setAttribute("aria-describedby", ID)
  let revealed = false
  const boundary = el.closest("dialog") ?? "clippingAncestors"
  const place = () => {
    if (run !== seq || anchor !== el) return
    if (!el.isConnected) return hideTip()
    void computePosition(placement.startsWith("bottom") ? underRow(el) : el, tip, {
      strategy: "fixed",
      placement,
      middleware: [offset(6), flip({ boundary }), shift({ boundary, padding: 8 })],
    }).then(({ x, y, placement: actual }) => {
      if (run !== seq || anchor !== el || !el.isConnected) return
      tip.style.left = `${Math.round(x)}px`
      tip.style.top = `${Math.round(y)}px`
      tip.dataset.side = actual.split("-")[0]
      if (!revealed && inPlace) {
        revealed = true
        tip.dataset.open = "true"
      }
      if (!revealed) {
        revealed = true
        tip.style.transition = "none"
        tip.dataset.open = "false"
        void tip.offsetWidth
        tip.style.transition = ""
        tip.dataset.open = "true"
      }
    })
  }
  stopFollow = autoUpdate(el, tip, place)
}

export function hideTip(): void {
  cancel()
  if (!anchor) return
  seq++
  stopFollow?.()
  stopFollow = null
  if (anchor.getAttribute("aria-describedby") === ID) anchor.removeAttribute("aria-describedby")
  anchor = null
  closedAt = performance.now()
  if (!card) return
  const wasOpen = card.dataset.open === "true"
  card.dataset.open = "false"
  cancelHide()
  if (!wasOpen || reducedMotion()) {
    card.hidden = true
    return
  }
  hideTimer = window.setTimeout(() => {
    hideTimer = null
    if (card && !anchor) card.hidden = true
  }, HIDE_MS)
}

export function hideTipOn(el: HTMLElement): void {
  if (anchor === el) hideTip()
}

function tipped(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null
  const el = target.closest<HTMLElement>("[title], [data-tip]")
  if (!el || el instanceof HTMLIFrameElement) return null
  const title = el.getAttribute("title")
  if (title !== null) {
    el.removeAttribute("title")
    if (title === "") return null
    el.dataset.tip = title
    if (!el.hasAttribute("aria-label") && !el.textContent?.trim()) el.setAttribute("aria-label", title)
  }
  if (el.getAttribute("aria-expanded") === "true") return null
  const cutOnly = el.dataset.tipCut !== undefined || alreadySaid(el, el.dataset.tip ?? "")
  if (cutOnly && !isCut(el) && !cutsInside(el)) return null
  return el.dataset.tip ? el : null
}

function showSoon(el: HTMLElement, now = false): void {
  if (el === anchor) return
  cancel()
  const warm = now || anchor !== null || performance.now() - closedAt < WARM_MS
  const show = () =>
    el.isConnected && el.dataset.tip && showTip(el, el.dataset.tip, el.textContent?.trim() ? "bottom-start" : "bottom")
  if (warm) show()
  else timer = window.setTimeout(show, SHOW_MS)
}

let touched = false
let installed = false

export function installTooltips(): void {
  if (installed) return
  installed = true
  sourceOf()
  document.addEventListener("pointerover", (e) => {
    if (e.pointerType === "touch" || e.buttons !== 0) return
    const el = tipped(e.target)
    if (el && el === pressed) return
    if (el) showSoon(el)
    else if (!(anchor && e.target instanceof Node && anchor.contains(e.target))) hideTip()
  })
  document.addEventListener("pointerout", (e) => {
    const from = tipped(e.target)
    if (!from || (e.relatedTarget instanceof Node && from.contains(e.relatedTarget))) return
    if (from === pressed) pressed = null
    hideTip()
  })
  document.addEventListener(
    "keydown",
    (e) => {
      if (e.isTrusted) touched = false
      if (e.key === "Escape") hideTip()
    },
    true,
  )
  document.addEventListener(
    "pointerdown",
    (e) => {
      touched = e.pointerType === "touch"
      pressed = touched ? null : tipped(e.target)
      hideTip()
    },
    true,
  )
  document.addEventListener("focusin", (e) => {
    const el = !touched && isFocusFromKeyboard() ? tipped(e.target) : null
    if (el) showSoon(el, true)
  })
  document.addEventListener("focusout", (e) => {
    if (e.target === anchor) hideTip()
  })
  window.addEventListener("blur", hideTip)
}
