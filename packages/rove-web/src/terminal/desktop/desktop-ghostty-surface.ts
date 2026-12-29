import {
  type Dispatch,
  type MutableRefObject,
  type RefObject,
  type SetStateAction,
  useEffect,
  useRef,
  useState,
} from "react"
import type { BridgeClient } from "../../bridge.ts"
import { terminalMayFocus } from "../../keys/esc-interrupt.ts"
import { covered } from "../../lib/focus-trap.ts"
import { exitIsReset } from "../../sessions/reset-guard.ts"
import { terminalFontFamily, terminalFontSize, terminalTheme } from "../../settings/prefs-theme.ts"
import { prefsStore } from "../../settings/prefs.ts"
import { activeStream } from "../../ui.ts"
import { startFailureOf } from "../failure/engine-failure.tsx"
import { type Notice, SCROLL_PAGE_LINES } from "../term-contract.ts"
import { focusedTerm, registerTerm } from "../term-control.ts"
import { confirmTerminalReset } from "../terminal-reset.tsx"
import type { TerminalViewProps } from "../terminal-view.tsx"
import type { createCopyHold } from "../xterm/term-copy.ts"
import { copyGhosttyText } from "./desktop-ghostty-io.ts"
import { attachGhosttyInput, readGhosttyAppearance, typedText } from "./desktop-ghostty-keys.ts"
import { appearanceKey, leaseGhosttySurface } from "./desktop-ghostty-pool.ts"
import { desktopTerminal } from "./desktop-terminal.ts"

export function useGhosttySurface(args: {
  client: BridgeClient
  taskId: string
  tabId: string
  leafId?: string
  expected: string
  shown: boolean
  surfaceIdRef: MutableRefObject<string>
  setSurfaceId: Dispatch<SetStateAction<string>>
  hostRef: RefObject<HTMLDivElement | null>
  hostRectRef: MutableRefObject<{ left: number; top: number } | null>
  imeRef: RefObject<HTMLTextAreaElement | null>
  latest: MutableRefObject<TerminalViewProps>
  quietNow: MutableRefObject<boolean>
  typing: MutableRefObject<ReturnType<typeof attachGhosttyInput> | null>
  hold: ReturnType<typeof createCopyHold>
  setScrolled: Dispatch<SetStateAction<number>>
  setSelected: Dispatch<SetStateAction<boolean>>
  setCursor: Dispatch<SetStateAction<string>>
  setNotice: Dispatch<SetStateAction<Notice>>
}) {
  const {
    client,
    taskId,
    tabId,
    leafId,
    expected,
    shown,
    surfaceIdRef,
    setSurfaceId,
    hostRef,
    hostRectRef,
    imeRef,
    latest,
    quietNow,
    typing,
    hold,
    setScrolled,
    setSelected,
    setCursor,
    setNotice,
  } = args

  const shownRef = useRef(shown)
  shownRef.current = shown

  useEffect(() => {
    const bridge = desktopTerminal()
    const id = surfaceIdRef.current
    if (!bridge || !id) return
    bridge.setVisible(id, shown && !document.hidden)
    if (!shown) {
      bridge.setFocus(id, false)
      if (imeRef.current && document.activeElement === imeRef.current) imeRef.current.blur()
    }
  }, [shown, surfaceIdRef, imeRef])

  useEffect(() => {
    const host = hostRef.current
    const bridge = desktopTerminal()
    if (!host || !bridge) return

    let disposed = false
    const rect = host.getBoundingClientRect()
    hostRectRef.current = { left: rect.left, top: rect.top }
    const scale0 = window.devicePixelRatio || 2
    const focusedOnMount =
      latest.current.focused !== false && shownRef.current && !quietNow.current && terminalMayFocus() && !covered()
    const leased = leaseGhosttySurface({
      bridge,
      expected,
      taskId,
      tabId,
      leafId,
      host,
      width: rect.width,
      height: rect.height,
      scale: scale0,
      appearance: readGhosttyAppearance(),
      visible: shownRef.current && !document.hidden,
      focus: focusedOnMount,
      preferredSurfaceId: surfaceIdRef.current,
    })
    const { entry } = leased
    const surfaceId = entry.surfaceId
    surfaceIdRef.current = surfaceId
    setSurfaceId(surfaceId)
    setScrolled(entry.back)
    setSelected(entry.hasSel)
    setCursor(entry.cursor)
    setNotice(entry.notice)

    const focusIme = () => {
      imeRef.current?.focus({ preventScroll: true })
    }

    const syncImePosition = () => {
      if (!imeRef.current) return
      void bridge
        .getImePoint(surfaceId)
        .then((pt) => {
          if (disposed || !imeRef.current) return
          imeRef.current.style.left = `${Math.max(0, pt.x)}px`
          imeRef.current.style.top = `${Math.max(0, pt.y)}px`
        })
        .catch(() => {})
    }

    const control = {
      stream: expected,
      focus: focusIme,
      input: (data: string) => {
        bridge.input(surfaceId, data)
        if (entry.back > 0) void bridge.performAction(surfaceId, "scroll_to_bottom")
      },
      paste: (text: string) => bridge.sendPaste(surfaceId, text),
      reattach: () => bridge.reattach(surfaceId),
      scrollPages: (direction: 1 | -1) =>
        void bridge.performAction(surfaceId, `scroll_page_lines:${direction * SCROLL_PAGE_LINES}`),
      hasSelection: () => entry.hasSel,
      copySelection: () => {
        if (!entry.hasSel) return false
        void bridge.getSelection(surfaceId).then((text) => {
          if (text.trim().length > 0) void copyGhosttyText(text)
          void bridge.performAction(surfaceId, "clear_selection")
        })
        return true
      },
      reset: () =>
        confirmTerminalReset(
          client,
          taskId,
          tabId,
          leafId,
          { cols: entry.cols || 80, rows: entry.rows || 24 },
          async () => {
            await bridge.reattach(surfaceId)
            focusIme()
          },
        ),
      size: () => ({ cols: entry.cols, rows: entry.rows }),
    }
    const unregister = registerTerm(control)

    entry.activeListener = (ev) => {
      if (disposed) return
      if (ev.action === "scrollbar") {
        setScrolled(entry.back)
      } else if (ev.action === "selection") {
        setSelected(entry.hasSel)
      } else if (ev.action === "cursor" && ev.cursor) {
        setCursor(ev.cursor)
      } else if (ev.action === "clipboardWrite" && ev.text) {
        hold.osc52(ev.text)
      } else if (ev.action === "notice" && ev.notice) {
        setNotice(ev.notice)
      } else if (ev.action === "exit") {
        setNotice({ kind: "exited", code: ev.code ?? null })
        if (!exitIsReset(expected)) latest.current.onExit?.()
      }
    }

    let resizeRaf = 0
    const sendResize = () => {
      resizeRaf = 0
      if (disposed) return
      const r = host.getBoundingClientRect()
      hostRectRef.current = { left: r.left, top: r.top }
      if (r.width <= 1 || r.height <= 1) return
      const scale = window.devicePixelRatio || 2
      const key = `${Math.round(r.width)},${Math.round(r.height)},${scale}`
      if (key === entry.lastSizeKey) return
      entry.lastSizeKey = key
      void bridge.resize(surfaceId, r.width, r.height, scale)
    }
    const scheduleResize = () => {
      if (!resizeRaf) resizeRaf = requestAnimationFrame(sendResize)
    }
    const ro = new ResizeObserver(scheduleResize)
    ro.observe(host)
    window.addEventListener("resize", scheduleResize)

    const onVis = () => bridge.setVisible(surfaceId, shownRef.current && !document.hidden)
    document.addEventListener("visibilitychange", onVis)

    const refreshAppearance = () => {
      const next = readGhosttyAppearance()
      const nextKey = appearanceKey(next)
      if (nextKey === entry.lastAppearanceKey) return
      entry.lastAppearanceKey = nextKey
      void bridge.setAppearance(surfaceId, next)
    }
    const offTheme = terminalTheme.subscribe(refreshAppearance)
    const offFont = terminalFontFamily.subscribe(refreshAppearance)
    const offSize = terminalFontSize.subscribe(refreshAppearance)
    const offPrefs = prefsStore.subscribe(refreshAppearance)

    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const precision = e.deltaMode === 0
      const scale = precision ? window.devicePixelRatio || 2 : 1
      bridge.mouseScroll(surfaceId, -e.deltaX * scale, -e.deltaY * scale, precision, 0)
    }
    host.addEventListener("wheel", onWheel, { passive: false })

    if (focusedOnMount) {
      focusIme()
      focusedTerm.set(control)
    }

    const ta = imeRef.current
    typing.current = ta
      ? attachGhosttyInput(ta, host, {
          preedit: (text) => bridge.sendPreedit(surfaceId, text),
          text: (text) => bridge.sendKey(surfaceId, typedText(text)),
          bytes: (data) => bridge.input(surfaceId, data),
        })
      : null
    const onTaFocus = () => {
      bridge.setFocus(surfaceId, true)
      focusedTerm.set(control)
      activeStream.set(expected)
      latest.current.onActivate?.()
      syncImePosition()
    }
    const onTaBlur = () => {
      bridge.setFocus(surfaceId, false)
      if (focusedTerm.get() === control) focusedTerm.set(null)
    }
    ta?.addEventListener("focus", onTaFocus)
    ta?.addEventListener("blur", onTaBlur)

    return () => {
      disposed = true
      if (resizeRaf) cancelAnimationFrame(resizeRaf)
      ro.disconnect()
      window.removeEventListener("resize", scheduleResize)
      document.removeEventListener("visibilitychange", onVis)
      host.removeEventListener("wheel", onWheel)
      ta?.removeEventListener("focus", onTaFocus)
      ta?.removeEventListener("blur", onTaBlur)
      typing.current?.dispose()
      typing.current = null
      offTheme()
      offFont()
      offSize()
      offPrefs()
      unregister()
      if (focusedTerm.get() === control) focusedTerm.set(null)
      if (activeStream.get() === expected) activeStream.set(null)
      leased.release()
    }
  }, [
    client,
    taskId,
    tabId,
    leafId,
    expected,
    surfaceIdRef,
    setSurfaceId,
    hold,
    hostRef,
    hostRectRef,
    imeRef,
    latest,
    quietNow,
    typing,
    setScrolled,
    setSelected,
    setCursor,
    setNotice,
  ])
}

export function useGhosttyRevive(args: {
  client: BridgeClient
  model: TerminalViewProps["model"]
  taskId: string
  tabId: string
  surfaceId: string
  engineExit: TerminalViewProps["engineExit"]
  usageLimit: TerminalViewProps["usageLimit"]
}) {
  const { client, model, taskId, tabId, surfaceId, engineExit } = args
  const [revive, setRevive] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null })
  const [answered, setAnswered] = useState<number | null>(null)
  const answeredExit = engineExit?.since === answered
  const [dismissedLimit, setDismissedLimit] = useState<number | null>(null)
  const usageLimit = args.usageLimit && args.usageLimit.since !== dismissedLimit ? args.usageLimit : null
  const reopening = useRef(false)

  const reopen = async (restartExited: boolean): Promise<void> => {
    if (reopening.current) return
    reopening.current = true
    setRevive({ busy: true, error: null })
    try {
      /* act-ok: 3 reopen shows busy */
      await client.request("term.revive", { taskId, tabId, ...(restartExited ? { restartExited } : {}) })
      await Promise.all([desktopTerminal()?.reattach(surfaceId), model.refreshTabsNow(taskId)])
      setAnswered(engineExit?.since ?? null)
      setRevive({ busy: false, error: null })
    } catch (err) {
      const known = startFailureOf(err) !== undefined
      if (known) await Promise.all([desktopTerminal()?.reattach(surfaceId), model.refreshTabsNow(taskId)])
      setRevive({ busy: false, error: known ? null : err instanceof Error ? err.message : String(err) })
    } finally {
      reopening.current = false
    }
  }

  return {
    revive,
    answeredExit,
    usageLimit,
    dismissLimit: () => usageLimit && setDismissedLimit(usageLimit.since),
    reopen,
  }
}
