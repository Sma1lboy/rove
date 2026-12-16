import { useEffect, useRef, useState } from "react"
import { t, useLocale } from "../i18n/index.ts"
import { terminalText } from "../keys/keymap-text.ts"
import { exitIsReset } from "../sessions/reset-guard.ts"
import { terminalFontFamily, terminalFontSize, terminalTheme } from "../settings/prefs-theme.ts"
import { prefsStore } from "../settings/prefs.ts"
import { useStore } from "../store.ts"
import { activeStream, toast } from "../ui.ts"
import { Button } from "../ui/button.tsx"
import { TERM_BODY, TERM_HOST, TERM_PANE, TERM_QUOTE, TERM_SCROLLED } from "../ui/shell.ts"
import { CtrlDictation, focusedComposer } from "../voice/ctrl-dictation.tsx"
import { talksFirst, useVoiceHosted } from "../voice/dictation-button.tsx"
import {
  copyGhosttyText,
  handleGhosttyPaste,
  pasteGhosttyClipboardImage,
  uploadAndPasteGhosttyFiles,
} from "./desktop-ghostty-io.ts"
import {
  attachGhosttyInput,
  domMods,
  domMouseButton,
  isModifierKey,
  readGhosttyAppearance,
  translateKeyEvent,
  typedText,
} from "./desktop-ghostty-keys.ts"
import { desktopTerminal } from "./desktop-terminal.ts"
import { TermComposer } from "./term-composer.tsx"
import { type Notice, SCROLL_PAGE_LINES, streamKey } from "./term-contract.ts"
import { focusedTerm, registerTerm } from "./term-control.ts"
import { createCopyHold } from "./term-copy.ts"
import { appendQuote, draftKey } from "./term-drafts.ts"
import { isBrowserReservedKey, isCopyChord, macDeleteKey } from "./term-keys.ts"
import { TermNotice } from "./term-notice.tsx"
import { fenceQuote } from "./term-quote.ts"
import { confirmTerminalReset } from "./terminal-reset.tsx"
import type { TerminalViewProps } from "./terminal-view.tsx"

const keepFocusFromMovingToBody = (e: React.MouseEvent) => e.preventDefault()

export function DesktopGhosttyTerminal(props: TerminalViewProps) {
  const { client, taskId, tabId, leafId } = props
  const atMenu =
    useStore(props.model.tasks)?.tasks.find((task) => task.id === taskId)?.tabStatus?.[tabId]?.kind === "needs-input"
  useLocale()
  const inComposer = useStore(focusedComposer) !== null
  useVoiceHosted(client)
  const quiet = props.composer === true && talksFirst(client)
  const quietNow = useRef(quiet)
  quietNow.current = quiet

  const hostRef = useRef<HTMLDivElement>(null)
  const imeRef = useRef<HTMLTextAreaElement>(null)
  const latest = useRef(props)
  latest.current = props

  const [notice, setNotice] = useState<Notice>({ kind: "none" })
  const [selected, setSelected] = useState(false)
  const [scrolled, setScrolled] = useState(0)
  const [cursor, setCursor] = useState("text")
  const [revive, setRevive] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null })
  const [surfaceId] = useState(() => `gt-${crypto.randomUUID()}`)
  const typing = useRef<ReturnType<typeof attachGhosttyInput> | null>(null)
  const [hold] = useState(() => createCopyHold((text) => void copyGhosttyText(text)))
  const expected = streamKey(taskId, tabId, leafId)

  useEffect(() => {
    const host = hostRef.current
    const bridge = desktopTerminal()
    if (!host || !bridge) return

    let cols = 0
    let rows = 0
    let hasSel = false
    let back = 0
    let disposed = false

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
        if (back > 0) void bridge.performAction(surfaceId, "scroll_to_bottom")
      },
      paste: (text: string) => bridge.sendPaste(surfaceId, text),
      reattach: () => bridge.reattach(surfaceId),
      scrollPages: (direction: 1 | -1) =>
        void bridge.performAction(surfaceId, `scroll_page_lines:${direction * SCROLL_PAGE_LINES}`),
      hasSelection: () => hasSel,
      copySelection: () => {
        if (!hasSel) return false
        void bridge.getSelection(surfaceId).then((text) => {
          if (text.trim().length > 0) void copyGhosttyText(text)
          void bridge.performAction(surfaceId, "clear_selection")
        })
        return true
      },
      reset: () =>
        confirmTerminalReset(client, taskId, tabId, leafId, { cols: cols || 80, rows: rows || 24 }, async () => {
          await bridge.reattach(surfaceId)
          focusIme()
        }),
      size: () => ({ cols, rows }),
    }
    const unregister = registerTerm(control)

    const offEvent = bridge.onEvent((ev) => {
      if (ev.id !== surfaceId) return
      if (ev.action === "size" && ev.cols && ev.rows) {
        cols = ev.cols
        rows = ev.rows
      } else if (ev.action === "scrollbar") {
        back = Math.max(0, (ev.total ?? 0) - (ev.offset ?? 0) - (ev.len ?? 0))
        setScrolled(back)
      } else if (ev.action === "selection") {
        hasSel = ev.selected === true
        setSelected(hasSel)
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
    })

    const rect = host.getBoundingClientRect()
    void bridge.create({
      id: surfaceId,
      taskId,
      tabId,
      leafId,
      width: Math.max(16, rect.width),
      height: Math.max(16, rect.height),
      scale: window.devicePixelRatio || 2,
      appearance: readGhosttyAppearance(),
      focus: latest.current.focused !== false && !quietNow.current,
    })

    let lastSize = ""
    let resizeRaf = 0
    const sendResize = () => {
      resizeRaf = 0
      if (disposed) return
      const r = host.getBoundingClientRect()
      if (r.width <= 1 || r.height <= 1) return
      const scale = window.devicePixelRatio || 2
      const key = `${Math.round(r.width)},${Math.round(r.height)},${scale}`
      if (key === lastSize) return
      lastSize = key
      void bridge.resize(surfaceId, r.width, r.height, scale)
    }
    const scheduleResize = () => {
      if (!resizeRaf) resizeRaf = requestAnimationFrame(sendResize)
    }
    const ro = new ResizeObserver(scheduleResize)
    ro.observe(host)
    window.addEventListener("resize", scheduleResize)

    const onVis = () => bridge.setVisible(surfaceId, !document.hidden)
    document.addEventListener("visibilitychange", onVis)

    const refreshAppearance = () => void bridge.setAppearance(surfaceId, readGhosttyAppearance())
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

    if (latest.current.focused !== false && !quietNow.current) {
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
      offEvent()
      unregister()
      if (focusedTerm.get() === control) focusedTerm.set(null)
      if (activeStream.get() === expected) activeStream.set(null)
      void bridge.destroy(surfaceId)
    }
  }, [client, taskId, tabId, leafId, expected, surfaceId, hold])

  useEffect(() => {
    if (props.focused && !quiet && imeRef.current && document.activeElement !== imeRef.current) {
      imeRef.current.focus({ preventScroll: true })
    }
  }, [props.focused, quiet])

  const handleQuoteSelection = async () => {
    const bridge = desktopTerminal()
    if (!bridge) return
    const sel = await bridge.getSelection(surfaceId)
    const quote = fenceQuote(sel)
    if (quote === null) return
    const key = draftKey(taskId, tabId)
    const composer = document.querySelector<HTMLFormElement>(`[data-composer="${CSS.escape(key)}"]`)
    if (composer && composer.offsetParent !== null) {
      appendQuote(key, quote)
      await bridge.performAction(surfaceId, "clear_selection")
      const field = composer.querySelector("textarea")
      field?.focus()
      field?.setSelectionRange(field.value.length, field.value.length)
      return
    }
    if (atMenu) {
      toast(t("quote.atMenu"), "error")
      return
    }
    bridge.sendPaste(surfaceId, quote)
    await bridge.performAction(surfaceId, "clear_selection")
    imeRef.current?.focus({ preventScroll: true })
  }

  const ownSession = !leafId || leafId === "leaf-1"
  const [answered, setAnswered] = useState<number | null>(null)
  const answeredExit = props.engineExit?.since === answered
  const [dismissedLimit, setDismissedLimit] = useState<number | null>(null)
  const usageLimit = props.usageLimit && props.usageLimit.since !== dismissedLimit ? props.usageLimit : null
  const reopening = useRef(false)
  const reopen = async (restartExited: boolean): Promise<void> => {
    if (reopening.current) return
    reopening.current = true
    setRevive({ busy: true, error: null })
    try {
      await client.request("term.revive", { taskId, tabId, ...(restartExited ? { restartExited } : {}) })
      await desktopTerminal()?.reattach(surfaceId)
      setAnswered(props.engineExit?.since ?? null)
      setRevive({ busy: false, error: null })
    } catch (err) {
      setRevive({ busy: false, error: err instanceof Error ? err.message : String(err) })
    } finally {
      reopening.current = false
    }
  }

  const relPos = (e: React.MouseEvent<HTMLElement>) => {
    const r = hostRef.current?.getBoundingClientRect()
    return r ? { x: e.clientX - r.left, y: e.clientY - r.top } : { x: 0, y: 0 }
  }

  const bridge = desktopTerminal()
  const refocus = () => imeRef.current?.focus({ preventScroll: true })
  const copySelected = (fallback: string) =>
    void (selected ? bridge?.getSelection(surfaceId) : Promise.resolve(fallback))?.then((text) => {
      if (text.trim().length > 0) void copyGhosttyText(text)
      if (selected) void bridge?.performAction(surfaceId, "clear_selection")
    })

  return (
    <div
      className={TERM_PANE}
      data-stream={expected}
      data-ghostty-terminal=""
      onDragOver={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return
        e.preventDefault()
        void uploadAndPasteGhosttyFiles(client, taskId, surfaceId, bridge, Array.from(e.dataTransfer.files)).then(
          refocus,
        )
      }}
      onPasteCapture={(e) => handleGhosttyPaste(e, client, taskId, surfaceId, bridge, refocus)}
    >
      <div className={TERM_BODY}>
        <div
          className={TERM_HOST}
          ref={hostRef}
          data-native-ghostty={surfaceId}
          style={{ position: "relative", overflow: "hidden", cursor }}
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onMouseDown={(e) => {
            keepFocusFromMovingToBody(e)
            if (e.button === 0) hold.press()
            refocus()
            const p = relPos(e)
            const mods = domMods(e)
            bridge?.mousePos(surfaceId, p.x, p.y, mods)
            bridge?.mouseButton(surfaceId, true, domMouseButton(e.button), mods)
          }}
          onMouseUp={(e) => {
            if (e.button === 0) hold.release()
            const p = relPos(e)
            const mods = domMods(e)
            bridge?.mousePos(surfaceId, p.x, p.y, mods)
            bridge?.mouseButton(surfaceId, false, domMouseButton(e.button), mods)
          }}
          onMouseMove={(e) => {
            const p = relPos(e)
            bridge?.mousePos(surfaceId, p.x, p.y, domMods(e))
          }}
        >
          <canvas
            data-ghostty-id={surfaceId}
            style={{ width: "100%", height: "100%", display: "block", pointerEvents: "none" }}
          />
          <textarea
            ref={imeRef}
            aria-label={t("settings.general.groupTerminal")}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              width: "1px",
              height: "1px",
              opacity: 0,
              padding: 0,
              border: 0,
              resize: "none",
              overflow: "hidden",
              pointerEvents: "none",
            }}
            onKeyDown={(e) => {
              hold.key()
              if (e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "v") {
                e.preventDefault()
                pasteGhosttyClipboardImage(client, taskId, surfaceId, bridge, refocus)
                return
              }
              const chord = isCopyChord(e.nativeEvent)
              const held = chord === "copy" ? hold.text() : ""
              if (chord && (selected || held)) {
                e.preventDefault()
                copySelected(held)
                return
              }
              if (chord === "copy" && e.ctrlKey) return e.preventDefault()
              const del = macDeleteKey(e.nativeEvent)
              if (!del && isBrowserReservedKey(e.nativeEvent)) return
              if (typing.current?.composing() || e.nativeEvent.isComposing || e.keyCode === 229) return
              const translated = translateKeyEvent(
                {
                  code: del?.code ?? e.code,
                  key: del?.key ?? e.key,
                  repeat: e.repeat,
                  shiftKey: e.shiftKey,
                  ctrlKey: e.ctrlKey || !!del,
                  altKey: e.altKey,
                  metaKey: e.metaKey && !del,
                  isComposing: false,
                },
                1,
              )
              if (!translated) return
              if (!isModifierKey(e.code)) {
                e.preventDefault()
                typing.current?.typed()
              }
              bridge?.sendKey(surfaceId, translated)
            }}
            onKeyUp={(e) => {
              const del = macDeleteKey(e.nativeEvent)
              if (
                (e.metaKey && !del) ||
                (!del && isBrowserReservedKey(e.nativeEvent)) ||
                typing.current?.composing() ||
                e.nativeEvent.isComposing ||
                e.keyCode === 229
              )
                return
              const translated = translateKeyEvent(
                {
                  code: del?.code ?? e.code,
                  key: del?.key ?? e.key,
                  repeat: false,
                  shiftKey: e.shiftKey,
                  ctrlKey: e.ctrlKey || !!del,
                  altKey: e.altKey,
                  metaKey: false,
                  isComposing: false,
                },
                0,
              )
              if (translated) bridge?.sendKey(surfaceId, translated)
            }}
            onCompositionStart={() => {
              void bridge?.getImePoint(surfaceId).then((pt) => {
                if (!imeRef.current) return
                imeRef.current.style.left = `${Math.max(0, pt.x)}px`
                imeRef.current.style.top = `${Math.max(0, pt.y)}px`
              })
            }}
          />
        </div>
        <TermNotice
          notice={notice}
          engineExit={answeredExit ? null : (props.engineExit ?? null)}
          model={props.model}
          taskId={taskId}
          tabId={tabId}
          revive={revive}
          onReopen={ownSession ? (restartExited) => void reopen(restartExited) : undefined}
          onRetryAttach={() => void bridge?.reattach(surfaceId)}
          usageLimit={usageLimit !== null}
          onDismissLimit={usageLimit ? () => setDismissedLimit(usageLimit.since) : undefined}
        />
        {selected && props.composer && (
          <Button
            variant="floating"
            className={TERM_QUOTE}
            title={t("quote.title")}
            onClick={() => void handleQuoteSelection()}
          >
            {t("quote.action")}
          </Button>
        )}
        {props.composer && (
          <CtrlDictation
            client={client}
            to={{ taskId, tabId }}
            active={props.focused !== false && props.shown !== false && !inComposer}
          />
        )}
        {scrolled > 0 && (
          <div className={`mono ${TERM_SCROLLED}`}>
            <span className="text-warning">{terminalText("scrolledBack", { lines: scrolled })}</span>
            <Button variant="link" onClick={() => void bridge?.performAction(surfaceId, "scroll_to_top")}>
              {terminalText("scrollFirst")}
            </Button>
            <Button variant="link" onClick={() => void bridge?.performAction(surfaceId, "scroll_to_bottom")}>
              {terminalText("scrollLatest")}
            </Button>
          </div>
        )}
      </div>
      {props.composer && <TermComposer model={props.model} taskId={taskId} tabId={tabId} />}
    </div>
  )
}
