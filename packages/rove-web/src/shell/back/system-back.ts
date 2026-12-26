import { setLayerHooks } from "@sma1lboy/rove-ui/dialog-parts/layer.ts"
import { EDGE_PX } from "@sma1lboy/rove-ui/swipe-row.tsx"
import { viewDepth } from "../../panels/panel-layout.ts"
import { botGroupFocus, newSession, page } from "../../ui.ts"
import { appShell } from "../app-shell.ts"
import { enterWorkspace, isNarrow, narrowPane, onNarrowChange } from "../layout.ts"
import { fromTab } from "../nav-history.ts"
import {
  awaitingOverlay,
  clearPendingOverlays,
  hasPrePushed,
  installLayers,
  overlayClosing,
  overlayOpened,
  setUABack,
  uaBackActive,
  withoutLayerPush,
} from "./layers.ts"

const KEY = "roveBack"
const LOAD_KEY = "roveLoad"
const STEP_KEY = "roveStep"
const FRAMES_KEY = "roveFrames"
const PREVIEW = '[data-kind="browser"] iframe'
const LOOK_MS = 120
const LOST_MS = 1000
const LATE_MS = 3000
const PUSH_GRACE_MS = 400
const UA_EDGE_MS = 1000
const UA_SETTLE_MS = 150
const OVERLAYS = '[role="menu"],[role="listbox"],dialog[open]'
const BUTTONS = '[data-nav="back"],[data-nav="close"]'
const TAB_AWAY = '[data-phone-tabs] [aria-current="page"]:not([data-tab="sessions"])'
const WATCHED = `${OVERLAYS},${BUTTONS},[data-phone-tabs],iframe`
const FIRST_TAB = '[data-phone-tabs] [data-tab="sessions"]'
const ROVE_ANIMATIONS: Record<string, true> = {
  "push-in": true,
  "push-out": true,
  "sheet-in": true,
  "sheet-out": true,
  "rise-in": true,
  "sink-out": true,
  "fade-in": true,
  "fade-out": true,
  "menu-in": true,
  "pop-in": true,
  "pop-out": true,
}

const shown = (el: Element): boolean =>
  el.getClientRects().length > 0 && getComputedStyle(el).pointerEvents !== "none" && !el.closest(".is-leaving, [inert]")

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

const numberAt = (key: string): number => {
  const value: unknown = history.state?.[key]
  return typeof value === "number" ? value : 0
}
const level = (): number => numberAt(KEY)
const stepHere = (): number => numberAt(STEP_KEY)

const thisLoad = Math.random().toString(36).slice(2)
const marked = (): boolean => typeof history.state?.[KEY] === "number"
const madeBeforeReload = (): boolean => history.state?.[LOAD_KEY] !== thisLoad
let previews = 0
const entry = (at: number, step = stepHere()) => ({
  ...history.state,
  [KEY]: at,
  [STEP_KEY]: step,
  [LOAD_KEY]: thisLoad,
  [FRAMES_KEY]: previews,
})
const mark = (at: number, step?: number) =>
  history.replaceState({ ...entry(at, step), [LOAD_KEY]: history.state?.[LOAD_KEY] ?? thisLoad }, "")

const concernsBack = ({ type, addedNodes, removedNodes }: MutationRecord): boolean =>
  type === "attributes" ||
  [...addedNodes, ...removedNodes].some(
    (node) => node instanceof Element && (node.matches(WATCHED) || node.querySelector(WATCHED) !== null),
  )

const isRoveClass = (el: Element): boolean => {
  for (const cls of el.classList) {
    const name = cls.slice(cls.lastIndexOf(":") + 1)
    if (name.startsWith("animate-") && ROVE_ANIMATIONS[name.slice(8)]) return true
  }
  return false
}

const effectTarget = (animation: Animation): Element | null => {
  const effect: unknown = animation.effect
  if (!effect || typeof effect !== "object" || !("target" in effect)) return null
  const target = effect.target
  return target instanceof Element ? target : null
}

const isRoveAnimation = (animation: Animation): boolean => {
  const target = effectTarget(animation)
  if (!target) return false
  if (typeof CSSAnimation !== "undefined" && animation instanceof CSSAnimation)
    return Boolean(ROVE_ANIMATIONS[animation.animationName]) && isRoveClass(target)
  if (typeof CSSTransition !== "undefined" && animation instanceof CSSTransition)
    return target.matches("[data-tab-pill],[data-tab-pill] *,[data-phone-head],[data-bottom-bar],[data-bottom-bar] *")
  return false
}

function finishRoveTransitions(except: Element | null = null): void {
  for (const animation of document.getAnimations()) {
    if (animation.playState !== "running") continue
    const target = effectTarget(animation)
    if (!target) continue
    if (except && (target === except || except.contains(target))) continue
    if (!isRoveAnimation(animation)) continue
    try {
      animation.finish()
    } catch {}
  }
}

function finishForFrames(frames: number): void {
  finishRoveTransitions()
  if (frames > 0) requestAnimationFrame(() => finishForFrames(frames - 1))
}

const visibleOverlayRoots = (): number => {
  const visible = all(OVERLAYS)
  return visible.filter((el) => !visible.some((other) => other !== el && other.contains(el))).length
}

const settingsAttr = (name: string, value: string): boolean =>
  [...document.querySelectorAll<HTMLElement>(`dialog[open][${name}="${value}"]`)].some(
    (el) => !el.closest(".is-leaving") && el.getClientRects().length > 0,
  )

function depthNow(): number {
  if (!isNarrow()) return 0
  const pageId = page.get()
  const composing = newSession.get() !== null
  const workspace = pageId !== null || narrowPane.get() === "workspace"
  let depth = workspace ? 1 : 0
  if (workspace && fromTab()) depth += 1
  if (workspace && pageId === null && !composing) depth += viewDepth()
  if (pageId === "bots" && botGroupFocus.get() !== null) depth += 1
  depth += visibleOverlayRoots()
  if (settingsAttr("data-settings-view", "section")) depth += 1
  if (settingsAttr("data-settings-search", "on")) depth += 1
  return depth
}

const depthShown = (): number => depthNow() || (isNarrow() && wayBack() ? 1 : 0)

const isIOS = (): boolean =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)

export function followSystemBack(): () => void {
  if (appShell()) return () => {}
  let depth = level()
  let hash = location.hash
  let going: number | null = null
  let wentBack = false
  let looking: ReturnType<typeof setTimeout> | undefined
  let lost: ReturnType<typeof setTimeout> | undefined
  let lostAt = Number.NEGATIVE_INFINITY
  let lastPushAt = Number.NEGATIVE_INFINITY
  let edgeAt = Number.NEGATIVE_INFINITY
  let backBusy = false
  let backQueue = 0
  let clearing: ReturnType<typeof setTimeout> | undefined
  let step = stepHere()
  let preview: Element | null = null

  const push = () => {
    depth += 1
    lastPushAt = performance.now()
    wentBack = false
    history.pushState(entry(depth), "")
  }

  installLayers({
    active: () => !appShell() && isNarrow(),
    depthNow,
    historyDepth: () => depth,
    push,
    reuse: () => {
      if (going !== null) going = Math.min(depth, going + 1)
    },
    finish: finishRoveTransitions,
  })
  setLayerHooks({ opened: overlayOpened, closing: overlayClosing, instant: uaBackActive })
  if (isNarrow() && !marked()) mark(depth)

  const holdUA = () => {
    setUABack(true)
    clearTimeout(clearing)
    clearing = setTimeout(() => setUABack(false), UA_SETTLE_MS)
  }

  const later = () => {
    looking ??= setTimeout(settle, LOOK_MS)
  }

  const armLost = () => {
    clearTimeout(lost)
    lost = setTimeout(() => {
      lostAt = performance.now()
      going = null
      settle()
    }, LOST_MS)
  }

  const trimTo = (target: number) => {
    if (going !== null || target >= depth) return
    going = target
    wentBack = true
    armLost()
    history.go(-1)
  }

  const pushMissing = (count: number) => {
    if (!wayBack()) return
    for (let i = 0; i < count; i++) {
      finishRoveTransitions()
      push()
    }
  }

  const followPreview = () => {
    const now = document.querySelector(PREVIEW)
    if (now === preview) return
    preview = now
    if (!now) return
    previews += 1
    if (!wentBack || !madeBeforeReload()) mark(depth)
  }

  const twinForPreview = () => {
    const misses = madeBeforeReload() ? wentBack || previews > 1 : wentBack && numberAt(FRAMES_KEY) < previews
    if (!preview || depth === 0 || !misses) return
    wentBack = false
    step += 1
    history.pushState(entry(depth, step), "")
  }

  const settle = () => {
    clearTimeout(looking)
    looking = undefined
    if (going !== null) return later()
    if (!isNarrow()) {
      if (depth > 0) return trimTo(0)
      return
    }
    if (!marked()) mark(depth)
    followPreview()
    const now = depthShown()
    if (now > depth) return pushMissing(now - depth)
    if (depth > now) {
      if (awaitingOverlay() || hasPrePushed()) return later()
      if (performance.now() - lastPushAt < PUSH_GRACE_MS) return later()
      return trimTo(now)
    }
    clearPendingOverlays()
    twinForPreview()
  }

  const runBack = () => {
    if (backBusy) return
    if (backQueue <= 0) return later()
    backBusy = true
    backQueue--
    withoutLayerPush(() => {
      const back = wayBack()
      window.dispatchEvent(new Event("systemback"))
      if (back) back()
    })
    if (backQueue > 0) {
      requestAnimationFrame(() => {
        backBusy = false
        runBack()
      })
      return
    }
    backBusy = false
    later()
  }

  const queueBack = (steps: number) => {
    backQueue += steps
    runBack()
  }

  const onTap = () => {
    if (backBusy || backQueue > 0) return
    void setTimeout(settle)
  }

  const onPop = (event: PopStateEvent) => {
    const moved = location.hash !== hash
    hash = location.hash
    const at = level()
    const from = depth
    const raw = Reflect.get(event, "hasUAVisualTransition")
    const field = typeof raw === "boolean" ? raw : undefined
    const edgeAge = performance.now() - edgeAt
    const bySystem = field === true || (isIOS() && edgeAge <= UA_EDGE_MS)
    const late =
      going === null && !bySystem && isNarrow() && marked() && at <= from && performance.now() - lostAt < LATE_MS
    const own = going !== null || late
    const ua = !own && bySystem
    console.debug("[rove] system back", {
      hasUAVisualTransition: field ?? "missing",
      derived: ua,
      own,
      edgeMs: Math.round(edgeAge),
      from,
      to: at,
    })
    wentBack = true
    if (late) {
      lostAt = Number.NEGATIVE_INFINITY
      step = stepHere()
      depth = at
      return later()
    }
    if (going !== null) {
      clearTimeout(lost)
      step = stepHere()
      if (at <= going) {
        going = null
        depth = at
        return later()
      }
      depth = at
      armLost()
      history.go(-1)
      return
    }
    if (!isNarrow()) {
      depth = at
      if (marked() && at < from) {
        going = -1
        armLost()
        history.go(-1)
        return
      }
      return later()
    }
    if (!marked()) {
      step += 1
      mark(depth, step)
      if (moved && depthShown() === 0 && depth === 0) {
        going = 0
        armLost()
        history.go(-1)
        return
      }
      return later()
    }
    const twin = at === from && stepHere() <= step
    step = stepHere()
    depth = at
    if (at < from || twin) {
      const to = twin ? at - 1 : at
      if (ua) holdUA()
      queueBack(Math.min(from - to, Math.max(0, depthShown() - to - backQueue)))
      if (ua) finishForFrames(3)
      return
    }
    if (at > from) {
      if (ua) holdUA()
      withoutLayerPush(() => {
        if (!wayBack()) enterWorkspace()
      })
      if (ua) finishForFrames(3)
      return later()
    }
    later()
  }

  const watch = new MutationObserver((records) => {
    if (looking === undefined && records.some(concernsBack)) later()
  })
  watch.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["open", "role", "data-nav", "aria-current", "data-settings-view", "data-settings-search"],
  })
  const offPane = narrowPane.subscribe(later)
  const onTouchStart = (event: TouchEvent) => {
    if (!isNarrow() || appShell() || event.touches.length !== 1) return
    const x = event.touches[0].clientX
    if (x <= EDGE_PX || x >= window.innerWidth - EDGE_PX) edgeAt = performance.now()
  }
  window.addEventListener("popstate", onPop)
  document.addEventListener("click", onTap, true)
  document.addEventListener("touchstart", onTouchStart, { passive: true, capture: true })
  const offNarrow = onNarrowChange(later)
  later()
  return () => {
    clearTimeout(looking)
    clearTimeout(lost)
    clearTimeout(clearing)
    watch.disconnect()
    window.removeEventListener("popstate", onPop)
    document.removeEventListener("click", onTap, true)
    document.removeEventListener("touchstart", onTouchStart, true)
    offPane()
    offNarrow()
    installLayers(null)
    setLayerHooks({ opened: null, closing: () => {}, instant: () => false })
    setUABack(false)
  }
}
