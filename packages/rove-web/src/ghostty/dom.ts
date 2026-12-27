import {
  type KeyInput,
  KeyModifiers,
  type PointerInput,
  type TerminalBufferState,
  type TerminalTheme,
  resolveTerminalTheme,
  terminalColorToCss,
} from "@gespenst/core/headless"
import { isBrowserReservedKey, macDeleteKey, unshiftedOf } from "../terminal/term-keys.ts"
import type { TerminalLayout } from "./measure.ts"

export interface DomParts {
  readonly root: HTMLDivElement
  readonly backgrounds: readonly HTMLCanvasElement[]
  readonly text: HTMLCanvasElement
  readonly input: HTMLTextAreaElement
}

export interface DomCallbacks {
  readonly getLayout: () => TerminalLayout
  readonly onFocus: (focused: boolean) => void
  readonly onKey: (input: KeyInput) => void
  readonly onText: (text: string) => void
  readonly onPaste: (text: string) => void
  readonly onPointer: (input: PointerInput) => void
  readonly onPointerRelease: () => void
  readonly onWheel: (input: PointerInput, lines: number) => void
  readonly focus: () => void
}

const BUTTONS = ["left", "middle", "right", "four", "five"] as const

export function applyThemeCss(root: HTMLElement, theme: TerminalTheme): void {
  const resolved = resolveTerminalTheme(theme)
  const bg = terminalColorToCss(resolved.background)
  const fg = terminalColorToCss(resolved.foreground)
  root.style.setProperty("--gespenst-terminal-background", bg)
  root.style.setProperty("--gespenst-terminal-foreground", fg)
  root.style.setProperty("--gespenst-terminal-cursor", terminalColorToCss(resolved.cursor))
  root.style.setProperty("--gespenst-terminal-selection-background", terminalColorToCss(resolved.selectionBackground))
  root.style.colorScheme = resolved.appearance
  root.style.color = fg
  root.style.backgroundColor = bg
}

export function buildDom(doc: Document, theme: TerminalTheme): DomParts {
  const root = doc.createElement("div")
  root.className = "gespenst"
  root.setAttribute("role", "application")
  root.setAttribute("aria-label", "Terminal")
  applyThemeCss(root, theme)

  const backgrounds = [0, 1, 2].map((idx) => {
    const c = doc.createElement("canvas")
    c.className = "gespenst__canvas gespenst__background"
    c.width = 1
    c.height = 1
    c.style.display = idx === 0 ? "block" : "none"
    return c
  })
  const text = doc.createElement("canvas")
  text.className = "gespenst__canvas gespenst__text"
  text.width = 1
  text.height = 1

  const input = doc.createElement("textarea")
  input.className = "gespenst__input"
  input.autocapitalize = "off"
  input.autocomplete = "off"
  input.spellcheck = false
  input.setAttribute("aria-label", "Terminal input")

  root.append(...backgrounds, text, input)
  return { root, backgrounds, text, input }
}

export function activateBackgroundSurface(dom: DomParts, surfaceIndex: number): void {
  for (let i = 0; i < dom.backgrounds.length; i++) {
    const canvas = dom.backgrounds[i]
    if (!canvas) continue
    if (i < surfaceIndex) {
      canvas.style.display = "none"
      canvas.remove()
    } else {
      canvas.style.display = i === surfaceIndex ? "block" : "none"
    }
  }
}

export function sizeCanvasesCss(dom: DomParts, layout: TerminalLayout): void {
  const cssW = `${layout.metrics.width / layout.metrics.devicePixelRatio}px`
  const cssH = `${layout.metrics.height / layout.metrics.devicePixelRatio}px`
  for (const c of [...dom.backgrounds, dom.text]) {
    c.style.width = cssW
    c.style.height = cssH
  }
}

export function positionInputAtCursor(
  input: HTMLTextAreaElement,
  state: TerminalBufferState,
  layout: TerminalLayout,
): void {
  const { cellWidth, cellHeight, devicePixelRatio } = layout.metrics
  const absY = state.scrollbackRows + state.cursorY
  const row = Math.max(0, Math.min(layout.rows - 1, absY - state.viewportY))
  const col = Math.max(0, Math.min(layout.cols - 1, state.cursorX))
  const left = `${(col * cellWidth) / devicePixelRatio}px`
  const top = `${(row * cellHeight) / devicePixelRatio}px`
  if (input.style.left !== left) input.style.left = left
  if (input.style.top !== top) input.style.top = top
}

export function watchDevicePixelRatio(onChange: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {}
  let disposed = false
  let query: MediaQueryList | null = null
  let handler: (() => void) | null = null
  const arm = () => {
    if (query && handler) query.removeEventListener("change", handler)
    if (disposed) return
    const mq = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
    const next = () => {
      if (disposed) return
      arm()
      onChange()
    }
    query = mq
    handler = next
    mq.addEventListener("change", next, { once: true })
  }
  arm()
  return () => {
    disposed = true
    if (query && handler) query.removeEventListener("change", handler)
    query = null
    handler = null
  }
}

function keyCodeOf(e: KeyboardEvent): string {
  if (e.code) return e.code
  switch (e.key) {
    case "Enter":
    case "Backspace":
    case "Tab":
    case "Escape":
    case "Delete":
    case "Insert":
    case "Home":
    case "End":
    case "PageUp":
    case "PageDown":
    case "ArrowUp":
    case "ArrowDown":
    case "ArrowLeft":
    case "ArrowRight":
      return e.key
    default:
      return "Unidentified"
  }
}

export function keyModifiers(e: Pick<KeyboardEvent, "shiftKey" | "ctrlKey" | "altKey" | "metaKey">): number {
  return (
    (e.shiftKey ? KeyModifiers.shift : 0) |
    (e.ctrlKey ? KeyModifiers.control : 0) |
    (e.altKey ? KeyModifiers.alt : 0) |
    (e.metaKey ? KeyModifiers.meta : 0)
  )
}

export function keyInputOf(e: KeyboardEvent): KeyInput {
  const altText = altGraphText(e)
  const mods = altText === undefined ? keyModifiers(e) : keyModifiers(e) & ~(KeyModifiers.alt | KeyModifiers.control)
  const text = altText ?? (e.key.length === 1 ? e.key : undefined)
  return {
    code: keyCodeOf(e),
    action: e.repeat ? "repeat" : "press",
    modifiers: mods,
    unshiftedCodepoint: unshiftedOf(e.code, e.key),
    consumedModifiers: text !== undefined && e.shiftKey ? KeyModifiers.shift : 0,
    composing: false,
    ...(text !== undefined ? { text } : {}),
  }
}

function deleteInput(del: { readonly code: string; readonly key: string }): Omit<KeyInput, "action"> {
  return {
    code: del.code,
    modifiers: KeyModifiers.control,
    unshiftedCodepoint: del.key.charCodeAt(0),
    consumedModifiers: 0,
    composing: false,
  }
}

function altGraphText(e: KeyboardEvent): string | undefined {
  if (e.key.length !== 1 || e.metaKey || (!e.altKey && !e.getModifierState("AltGraph"))) return undefined
  const base = /^Key[A-Z]$/.test(e.code)
    ? e.code.slice(3).toLowerCase()
    : /^Digit[0-9]$/.test(e.code)
      ? e.code.slice(5)
      : undefined
  if (base === undefined || e.key.toLowerCase() !== base) return e.key
  return undefined
}

function toPointerInput(
  e: PointerEvent | WheelEvent,
  action: PointerInput["action"],
  layout: TerminalLayout,
): PointerInput {
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const dpr = layout.metrics.devicePixelRatio
  const btn = e.button >= 0 ? BUTTONS[e.button] : undefined
  return {
    action,
    x: (e.clientX - rect.left) * dpr,
    y: (e.clientY - rect.top) * dpr,
    anyButtonPressed: "buttons" in e && e.buttons !== 0,
    forceSelection: e.shiftKey,
    rectangle: e.altKey,
    modifiers:
      (e.shiftKey ? KeyModifiers.shift : 0) |
      (e.ctrlKey ? KeyModifiers.control : 0) |
      (e.altKey ? KeyModifiers.alt : 0) |
      (e.metaKey ? KeyModifiers.meta : 0),
    ...(btn ? { button: btn } : {}),
    timeMs: e.timeStamp,
  }
}

const TAP_SLOP_PX = 6

export function isTap(
  down: { readonly x: number; readonly y: number },
  up: { readonly x: number; readonly y: number },
) {
  return Math.abs(up.x - down.x) < TAP_SLOP_PX && Math.abs(up.y - down.y) < TAP_SLOP_PX
}

type DomListener = <K extends keyof HTMLElementEventMap>(
  el: HTMLElement,
  type: K,
  fn: (ev: HTMLElementEventMap[K]) => void,
  opts?: AddEventListenerOptions,
) => void

function bindPointerAndWheel(root: HTMLElement, cb: DomCallbacks, on: DomListener): void {
  let wheelRem = 0
  let touchDown: { readonly id: number; readonly x: number; readonly y: number } | null = null
  on(root, "pointerdown", (e) => {
    if (e.pointerType === "touch") touchDown = { id: e.pointerId, x: e.clientX, y: e.clientY }
    else cb.focus()
    root.setPointerCapture(e.pointerId)
    cb.onPointer(toPointerInput(e, "press", cb.getLayout()))
  })
  on(root, "mousedown", (e) => e.preventDefault())
  on(root, "pointermove", (e) => {
    cb.onPointer(toPointerInput(e, "motion", cb.getLayout()))
  })
  on(root, "pointerup", (e) => {
    if (touchDown?.id === e.pointerId && isTap(touchDown, { x: e.clientX, y: e.clientY })) cb.focus()
    touchDown = null
    cb.onPointer(toPointerInput(e, "release", cb.getLayout()))
    cb.onPointerRelease()
    if (root.hasPointerCapture(e.pointerId)) root.releasePointerCapture(e.pointerId)
    e.preventDefault()
  })
  on(
    root,
    "wheel",
    (e) => {
      e.preventDefault()
      if (e.deltaY === 0) return
      const layout = cb.getLayout()
      const rowPx = layout.metrics.cellHeight / layout.metrics.devicePixelRatio
      const rows = e.deltaMode === 1 ? e.deltaY : e.deltaMode === 2 ? e.deltaY * layout.rows : e.deltaY / rowPx
      wheelRem += rows
      const whole = Math.trunc(wheelRem)
      if (whole === 0) return
      wheelRem -= whole
      const ptr = toPointerInput(e, "press", layout)
      cb.onWheel({ ...ptr, button: whole < 0 ? "four" : "five" }, whole)
    },
    { passive: false },
  )
}

const MODIFIERS_BEFORE_A_COMMITTED_CHARACTER = new Set(["Shift", "AltGraph"])

function bindKeyboardAndIme(input: HTMLTextAreaElement, cb: DomCallbacks, on: DomListener): void {
  let composing = false
  let committed = ""
  on(input, "focus", () => cb.onFocus(true))
  on(input, "blur", () => cb.onFocus(false))
  on(input, "compositionstart", () => {
    composing = true
    committed = ""
  })
  on(input, "input", () => {
    if (composing) return
    if (committed && input.value === committed) {
      committed = ""
      input.value = ""
      return
    }
    if (input.value) {
      cb.onText(input.value.replace(/\r\n|\r|\n/g, "\r"))
      input.value = ""
    }
  })
  on(input, "compositionend", (e) => {
    composing = false
    committed = e.data
    if (e.data) cb.onText(e.data)
    input.value = ""
  })
  on(input, "paste", (e) => {
    const text = e.clipboardData?.getData("text/plain")
    if (text !== undefined) cb.onPaste(text)
    e.preventDefault()
  })
  on(input, "keydown", (e) => {
    if (composing || e.isComposing || e.key === "Process" || e.keyCode === 229) return
    const del = macDeleteKey(e)
    if (del) cb.onKey({ ...deleteInput(del), action: e.repeat ? "repeat" : "press" })
    else if (isBrowserReservedKey(e)) return
    else cb.onKey(keyInputOf(e))
    if (!MODIFIERS_BEFORE_A_COMMITTED_CHARACTER.has(e.key)) e.preventDefault()
  })
  on(input, "keyup", (e) => {
    const del = macDeleteKey(e)
    if (composing || e.isComposing || (!del && isBrowserReservedKey(e))) return
    cb.onKey(
      del
        ? { ...deleteInput(del), action: "release" }
        : { code: keyCodeOf(e), action: "release", modifiers: keyModifiers(e) },
    )
    e.preventDefault()
  })
}

export function bindTerminalDom(dom: DomParts, cb: DomCallbacks): () => void {
  const cleanups: Array<() => void> = []
  const on: DomListener = (el, type, fn, opts) => {
    el.addEventListener(type, fn, opts)
    cleanups.push(() => el.removeEventListener(type, fn, opts))
  }
  bindPointerAndWheel(dom.root, cb, on)
  bindKeyboardAndIme(dom.input, cb, on)
  return () => {
    for (const fn of cleanups.splice(0)) fn()
  }
}
