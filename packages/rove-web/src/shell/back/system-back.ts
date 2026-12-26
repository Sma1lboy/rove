import { appShell } from "../app-shell.ts"
import { enterWorkspace, isNarrow, narrowPane, onNarrowChange } from "../layout.ts"

const KEY = "roveBack"
const TOP = 2
const LOOK_MS = 120
const LOST_MS = 1000
const OVERLAYS = '[role="menu"],[role="listbox"],dialog[open]'
const BUTTONS = '[data-nav="back"],[data-nav="close"]'
const TAB_AWAY = '[data-phone-tabs] [aria-current="page"]:not([data-tab="sessions"])'
const WATCHED = `${OVERLAYS},${BUTTONS},[data-phone-tabs]`
const FIRST_TAB = '[data-phone-tabs] [data-tab="sessions"]'

const shown = (el: Element): boolean => el.getClientRects().length > 0 && getComputedStyle(el).pointerEvents !== "none"

const all = (selector: string, within: ParentNode = document): HTMLElement[] =>
  [...within.querySelectorAll<HTMLElement>(selector)].filter(shown)

function uncovered(el: HTMLElement): boolean {
  const { left, top, width, height } = el.getBoundingClientRect()
  return el.contains(document.elementFromPoint(left + width / 2, top + height / 2))
}

const topButton = (within?: ParentNode): HTMLElement | undefined => {
  const buttons = all(BUTTONS, within)
  return buttons.filter(uncovered).at(-1) ?? buttons.at(-1)
}

const pressEscape = (el: HTMLElement) =>
  el.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true, cancelable: true }),
  )

export const topOverlay = (): HTMLElement | undefined => all(OVERLAYS).at(-1)

export function wayBack(): (() => void) | null {
  const overlay = topOverlay()
  if (overlay) {
    const button = topButton(overlay)
    return () => void (button ? button.click() : pressEscape(overlay))
  }
  const button = topButton() ?? (document.querySelector(TAB_AWAY) && all(FIRST_TAB)[0])
  return button ? () => button.click() : null
}

const level = (): number => {
  const at: unknown = history.state?.[KEY]
  return typeof at === "number" ? at : 0
}

const LOAD_KEY = "roveLoad"
const thisLoad = Math.random().toString(36).slice(2)
const marked = (): boolean => typeof history.state?.[KEY] === "number"
const madeBeforeReload = (): boolean => history.state?.[LOAD_KEY] !== thisLoad
const mark = (at: number) => history.replaceState({ ...history.state, [KEY]: at, [LOAD_KEY]: thisLoad }, "")
const add = (at: number) => history.pushState({ [KEY]: at, [LOAD_KEY]: thisLoad }, "")

const concernsBack = ({ type, addedNodes, removedNodes }: MutationRecord): boolean =>
  type === "attributes" ||
  [...addedNodes, ...removedNodes].some(
    (node) => node instanceof Element && (node.matches(WATCHED) || node.querySelector(WATCHED) !== null),
  )

export function followSystemBack(): () => void {
  if (appShell()) return () => {}
  let seen = level()
  let hash = location.hash
  let going: number | null = null
  let wentBack = false
  let looking: ReturnType<typeof setTimeout> | undefined
  let lost: ReturnType<typeof setTimeout> | undefined

  const goTo = (to: number) => {
    if (to === level()) return
    going = to
    wentBack = true
    lost = setTimeout(() => {
      going = null
      settle()
    }, LOST_MS)
    history.go(Math.sign(to - level()))
  }
  const settle = () => {
    clearTimeout(looking)
    looking = undefined
    if (going !== null) return
    if (isNarrow() && !marked()) mark(0)
    const wanted = isNarrow() && wayBack() !== null
    if (!wanted) return goTo(0)
    if (level() >= TOP) {
      if (wentBack && madeBeforeReload()) add(TOP)
      return
    }
    if (level() > 0) return goTo(TOP)
    for (let at = 1; at <= TOP; at++) add(at)
    seen = TOP
  }
  const later = () => {
    looking ??= setTimeout(settle, LOOK_MS)
  }
  const onTap = () => void setTimeout(settle)
  const levelOfNew = (moved: boolean): number => {
    if (moved) return seen + 1
    return going === null && seen >= TOP ? seen : 0
  }
  const onPop = () => {
    const moved = location.hash !== hash
    hash = location.hash
    if (isNarrow() && !marked()) {
      mark(levelOfNew(moved))
      if (level() > 0) {
        seen = level()
        return later()
      }
    }
    const at = level()
    const from = seen
    const to = going
    seen = at
    going = null
    clearTimeout(lost)
    if (at === to) return onTap()
    if (to !== null && Math.sign(at - from) === Math.sign(to - from))
      return Math.sign(to - at) === Math.sign(to - from) ? goTo(to) : onTap()
    if (!isNarrow()) return at < from ? goTo(-1) : later()
    if (at > from) {
      if (!wayBack()) enterWorkspace()
      return later()
    }
    const back = wayBack()
    if (!back) return later()
    goTo(TOP)
    window.dispatchEvent(new Event("systemback"))
    back()
    later()
  }
  const watch = new MutationObserver((records) => {
    if (looking === undefined && records.some(concernsBack)) later()
  })
  watch.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["open", "role", "data-nav", "aria-current"],
  })
  const offPane = narrowPane.subscribe(later)
  window.addEventListener("popstate", onPop)
  document.addEventListener("click", onTap, true)
  const offNarrow = onNarrowChange(later)
  later()
  return () => {
    clearTimeout(looking)
    clearTimeout(lost)
    watch.disconnect()
    window.removeEventListener("popstate", onPop)
    document.removeEventListener("click", onTap, true)
    offPane()
    offNarrow()
  }
}
