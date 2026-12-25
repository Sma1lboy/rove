import { type RefObject, useEffect, useRef, useState } from "react"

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

export function useFrameMissing(ready: boolean): { readonly missing: boolean; readonly onLoad: () => void } {
  const [loaded, setLoaded] = useState(false)
  const [missing, setMissing] = useState(false)
  useEffect(() => {
    if (!loaded || ready) return
    const timer = setTimeout(() => setMissing(true), READY_WAIT_MS)
    return () => clearTimeout(timer)
  }, [loaded, ready])
  return { missing, onLoad: () => setLoaded(true) }
}

const TYPING_MS = 500
const ACTIVATION_MS = 5_000
const SETTLE_MS = 30

export function useKeepFocus(frame: RefObject<HTMLIFrameElement | null>): void {
  useEffect(() => {
    let last = document.activeElement
    let typedAt = Number.NEGATIVE_INFINITY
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
      const touched =
        !matchMedia("(hover: hover)").matches && navigator.userActivation?.isActive === true && sinceKey > ACTIVATION_MS
      if (sinceKey > TYPING_MS && (el.matches(":hover") || touched)) return
      if (last instanceof HTMLElement && last !== el && last.isConnected && last !== document.body) last.focus()
      else el.blur()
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
    window.addEventListener("blur", onBlur)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener("focusin", onFocus)
      document.removeEventListener("keydown", onKey, true)
      document.removeEventListener("pointerdown", onPointer, true)
      window.removeEventListener("blur", onBlur)
    }
  }, [frame])
}
