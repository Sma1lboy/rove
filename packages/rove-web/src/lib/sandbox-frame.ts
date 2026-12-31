import { type RefObject, useEffect, useRef, useState } from "react"
import { pageAnswers } from "../desktop/version-reload.ts"

export const framePage = (name: "artifact-frame.html" | "widget-frame.html"): string =>
  `${(import.meta.env.BASE_URL ?? "/").replace("/relay-client/", "/")}${name}`

export const SANDBOX_FRAME = { sandbox: "allow-scripts", referrerPolicy: "no-referrer" } as const

export function useFrameMessages(frame: RefObject<HTMLIFrameElement | null>, hear: (data: unknown) => void): void {
  const latest = useRef(hear)
  latest.current = hear
  useEffect(() => {
    const listen = (event: MessageEvent) => {
      if (frame.current && event.source === frame.current.contentWindow) latest.current(event.data)
    }
    window.addEventListener("message", listen)
    return () => window.removeEventListener("message", listen)
  }, [frame])
}

export function tellFrame(frame: RefObject<HTMLIFrameElement | null>, data: Record<string, unknown>): void {
  frame.current?.contentWindow?.postMessage(data, "*")
}

const READY_WAIT_MS = 1_000
const LOAD_WAIT_MS = 3_000
const ASK_AGAIN_MS = 1_000

export interface FrameLoad {
  readonly attempt: number
  readonly missing: boolean
  readonly onLoad: () => void
}

export function useFrameLoad(src: string, ready: boolean): FrameLoad {
  const [{ attempt, loaded }, setTry] = useState({ attempt: 0, loaded: false })
  const [missing, setMissing] = useState(false)
  useEffect(() => {
    if (ready || missing) return
    let live = true
    const check = async () => {
      while (live && !(await pageAnswers(src))) await new Promise((next) => setTimeout(next, ASK_AGAIN_MS))
      if (!live) return
      if (loaded && attempt > 0) setMissing(true)
      else setTry({ attempt: attempt + 1, loaded: false })
    }
    const timer = setTimeout(() => void check(), loaded ? READY_WAIT_MS : LOAD_WAIT_MS)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [src, ready, missing, attempt, loaded])
  return { attempt, missing, onLoad: () => setTry((now) => ({ ...now, loaded: true })) }
}

const TYPING_MS = 500
const ACTIVATION_MS = 5_000
const SETTLE_MS = 30

export function useKeepFocus(frame: RefObject<HTMLIFrameElement | null>): void {
  useEffect(() => {
    let last = document.activeElement
    let typedAt = Number.NEGATIVE_INFINITY
    let enteredAt = Number.NEGATIVE_INFINITY
    let mouse: { x: number; y: number } | null = null
    let tabbed = false
    let timer = 0
    const onFocus = () => {
      if (document.activeElement !== frame.current) last = document.activeElement
    }
    const onKey = (event: KeyboardEvent) => {
      typedAt = performance.now()
      tabbed = event.key === "Tab"
    }
    const giveBack = () => {
      const el = frame.current
      if (!el || document.activeElement !== el || tabbed) return
      const sinceKey = performance.now() - typedAt
      if (el.matches(":hover") && enteredAt > typedAt) return
      const touched =
        !matchMedia("(hover: hover)").matches && navigator.userActivation?.isActive === true && sinceKey > ACTIVATION_MS
      if (sinceKey > TYPING_MS && (el.matches(":hover") || touched)) return
      if (last instanceof HTMLElement && last !== el && last.isConnected && last !== document.body) last.focus()
      else el.blur()
    }
    const onMouse = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return
      const { clientX: x, clientY: y, target } = event
      if (target === frame.current && mouse && (mouse.x !== x || mouse.y !== y)) enteredAt = performance.now()
      mouse = target instanceof HTMLIFrameElement ? null : { x, y }
    }
    const onBlur = () => {
      timer = window.setTimeout(giveBack, SETTLE_MS)
    }
    const onPointer = () => {
      tabbed = false
    }
    document.addEventListener("focusin", onFocus)
    document.addEventListener("keydown", onKey, true)
    document.addEventListener("pointerdown", onPointer, true)
    document.addEventListener("pointerover", onMouse, true)
    document.addEventListener("pointermove", onMouse, true)
    window.addEventListener("blur", onBlur)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener("focusin", onFocus)
      document.removeEventListener("keydown", onKey, true)
      document.removeEventListener("pointerdown", onPointer, true)
      document.removeEventListener("pointerover", onMouse, true)
      document.removeEventListener("pointermove", onMouse, true)
      window.removeEventListener("blur", onBlur)
    }
  }, [frame])
}
