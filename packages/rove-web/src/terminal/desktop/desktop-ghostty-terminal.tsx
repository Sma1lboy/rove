import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useEffect, useRef, useState } from "react"
import { t, useLocale } from "../../i18n/index.ts"
import { giveTerminalFocus } from "../../keys/esc-interrupt.ts"
import { terminalText } from "../../keys/keymap-text.ts"
import { useEveryRow } from "../../lib/every-row.ts"
import { tabAtMenu } from "../../split/tab-at-menu.ts"
import { useStore } from "../../store.ts"
import { TERM_BODY, TERM_HOST, TERM_PANE, TERM_QUOTE, TERM_SCROLLED } from "../../ui/shell/shell.ts"
import { CtrlDictation, focusedComposer } from "../../voice/ctrl-dictation.tsx"
import { talksFirst, useVoiceHosted } from "../../voice/dictation-button.tsx"
import { TermComposer } from "../composer/term-composer.tsx"
import { type Notice, streamKey } from "../term-contract.ts"
import { TermNotice } from "../term-notice.tsx"
import type { TerminalViewProps } from "../terminal-view.tsx"
import { createCopyHold } from "../xterm/term-copy.ts"
import {
  copyGhosttyText,
  handleGhosttyKeyDown,
  handleGhosttyKeyUp,
  handleGhosttyPaste,
  quoteGhosttySelection,
  uploadAndPasteGhosttyFiles,
} from "./desktop-ghostty-io.ts"
import { type attachGhosttyInput, domMods, domMouseButton } from "./desktop-ghostty-keys.ts"
import { peekParkedSurfaceId } from "./desktop-ghostty-pool.ts"
import { useGhosttyRevive, useGhosttySurface } from "./desktop-ghostty-surface.ts"
import { desktopTerminal } from "./desktop-terminal.ts"

const keepFocusFromMovingToBody = (e: React.MouseEvent) => e.preventDefault()

export function DesktopGhosttyTerminal(props: TerminalViewProps) {
  const { client, taskId, tabId, leafId } = props
  const row = useEveryRow(props.model).find((task) => task.id === taskId)
  const atMenu = tabAtMenu(row, tabId, leafId)
  useLocale()
  const inComposer = useStore(focusedComposer) !== null
  useVoiceHosted(client)
  const quiet = props.composer === true && talksFirst(client)
  const quietNow = useRef(quiet)
  quietNow.current = quiet

  const hostRef = useRef<HTMLDivElement>(null)
  const hostRectRef = useRef<{ left: number; top: number } | null>(null)
  const imeRef = useRef<HTMLTextAreaElement>(null)
  const latest = useRef(props)
  latest.current = props
  const mouseRafRef = useRef(0)
  const pendingMouseRef = useRef<{ x: number; y: number; mods: number } | null>(null)
  const lastMouseRef = useRef<{ id: string; x: number; y: number; mods: number } | null>(null)

  const [notice, setNotice] = useState<Notice>({ kind: "none" })
  const [selected, setSelected] = useState(false)
  const [scrolled, setScrolled] = useState(0)
  const [cursor, setCursor] = useState("text")
  const expected = streamKey(taskId, tabId, leafId)
  const [surfaceId, setSurfaceId] = useState(() => peekParkedSurfaceId(expected) ?? `gt-${crypto.randomUUID()}`)
  const surfaceIdRef = useRef(surfaceId)
  const typing = useRef<ReturnType<typeof attachGhosttyInput> | null>(null)
  const [hold] = useState(() => createCopyHold((text) => void copyGhosttyText(text)))

  useGhosttySurface({
    client,
    taskId,
    tabId,
    leafId,
    expected,
    shown: props.shown !== false,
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
  })

  const arrived = useRef(false)
  useEffect(() => {
    return () => {
      if (mouseRafRef.current) {
        cancelAnimationFrame(mouseRafRef.current)
        mouseRafRef.current = 0
      }
      pendingMouseRef.current = null
      lastMouseRef.current = null
      arrived.current = false
    }
  }, [])

  const shouldFocus = props.focused === true && props.shown !== false && !quiet
  useEffect(() => {
    const fresh = !arrived.current
    arrived.current = true
    if (shouldFocus)
      return giveTerminalFocus(expected, fresh, () => {
        if (document.activeElement !== imeRef.current) imeRef.current?.focus({ preventScroll: true })
      })
    if (props.shown === false) {
      if (imeRef.current && document.activeElement === imeRef.current) imeRef.current.blur()
      const id = surfaceIdRef.current
      if (id) desktopTerminal()?.setFocus(id, false)
    }
  }, [shouldFocus, props.shown, expected])

  const ownSession = !leafId || leafId === "leaf-1"
  const { revive, answeredExit, usageLimit, dismissLimit, reopen } = useGhosttyRevive({
    client,
    model: props.model,
    taskId,
    tabId,
    surfaceId,
    engineExit: props.engineExit,
    usageLimit: props.usageLimit,
  })

  const refreshHostRect = () => {
    const r = hostRef.current?.getBoundingClientRect()
    if (r) hostRectRef.current = { left: r.left, top: r.top }
    return hostRectRef.current
  }

  const relPos = (e: React.MouseEvent<HTMLElement>, fresh = false) => {
    const r = fresh ? refreshHostRect() : (hostRectRef.current ?? refreshHostRect())
    return r ? { x: e.clientX - r.left, y: e.clientY - r.top } : { x: 0, y: 0 }
  }

  const cancelPendingMouse = () => {
    if (mouseRafRef.current) {
      cancelAnimationFrame(mouseRafRef.current)
      mouseRafRef.current = 0
    }
    pendingMouseRef.current = null
  }

  const bridge = desktopTerminal()
  const activeSurfaceId = () => surfaceIdRef.current
  const refocus = () => imeRef.current?.focus({ preventScroll: true })
  const copySelected = (fallback: string) =>
    void (selected ? bridge?.getSelection(activeSurfaceId()) : Promise.resolve(fallback))?.then((text) => {
      if (text.trim().length > 0) void copyGhosttyText(text)
      if (selected) void bridge?.performAction(activeSurfaceId(), "clear_selection")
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
        void uploadAndPasteGhosttyFiles(
          client,
          taskId,
          activeSurfaceId(),
          bridge,
          Array.from(e.dataTransfer.files),
        ).then(refocus)
      }}
      onPasteCapture={(e) => handleGhosttyPaste(e, client, taskId, activeSurfaceId(), bridge, refocus)}
    >
      <div className={TERM_BODY}>
        <div
          className={TERM_HOST}
          ref={hostRef}
          data-native-ghostty={surfaceId}
          style={{ position: "relative", overflow: "hidden", cursor }}
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onMouseEnter={() => {
            refreshHostRect()
          }}
          onMouseDown={(e) => {
            keepFocusFromMovingToBody(e)
            if (e.button === 0) hold.press()
            refocus()
            cancelPendingMouse()
            const p = relPos(e, true)
            const mods = domMods(e)
            const id = activeSurfaceId()
            lastMouseRef.current = { id, x: Math.round(p.x), y: Math.round(p.y), mods }
            bridge?.mousePos(id, p.x, p.y, mods)
            bridge?.mouseButton(id, true, domMouseButton(e.button), mods)
          }}
          onMouseUp={(e) => {
            if (e.button === 0) hold.release()
            cancelPendingMouse()
            const p = relPos(e)
            const mods = domMods(e)
            const id = activeSurfaceId()
            lastMouseRef.current = { id, x: Math.round(p.x), y: Math.round(p.y), mods }
            bridge?.mousePos(id, p.x, p.y, mods)
            bridge?.mouseButton(id, false, domMouseButton(e.button), mods)
          }}
          onMouseMove={(e) => {
            const p = relPos(e)
            const mods = domMods(e)
            pendingMouseRef.current = { x: p.x, y: p.y, mods }
            if (mouseRafRef.current) return
            mouseRafRef.current = requestAnimationFrame(() => {
              mouseRafRef.current = 0
              const next = pendingMouseRef.current
              pendingMouseRef.current = null
              if (!next) return
              const id = activeSurfaceId()
              const rx = Math.round(next.x)
              const ry = Math.round(next.y)
              const prev = lastMouseRef.current
              if (prev && prev.id === id && prev.x === rx && prev.y === ry && prev.mods === next.mods) return
              lastMouseRef.current = { id, x: rx, y: ry, mods: next.mods }
              bridge?.mousePos(id, next.x, next.y, next.mods)
            })
          }}
        >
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
            onKeyDown={(e) =>
              handleGhosttyKeyDown(e, {
                client,
                taskId,
                surfaceId: activeSurfaceId(),
                bridge,
                hold,
                typing: typing.current,
                selected,
                copySelected,
                refocus,
              })
            }
            onKeyUp={(e) => handleGhosttyKeyUp(e, { surfaceId: activeSurfaceId(), bridge, typing: typing.current })}
            onCompositionStart={() => {
              void bridge?.getImePoint(activeSurfaceId()).then((pt) => {
                if (!imeRef.current) return
                imeRef.current.style.left = `${Math.max(0, pt.x)}px`
                imeRef.current.style.top = `${Math.max(0, pt.y)}px`
              })
            }}
          />
        </div>
        <TermNotice
          composer={props.composer}
          notice={notice}
          engineExit={answeredExit ? null : (props.engineExit ?? null)}
          model={props.model}
          taskId={taskId}
          tabId={tabId}
          leafId={leafId}
          revive={revive}
          onReopen={ownSession ? (restartExited) => void reopen(restartExited) : undefined}
          onRetryAttach={() => void bridge?.reattach(activeSurfaceId())}
          usageLimit={usageLimit !== null}
          onDismissLimit={usageLimit ? dismissLimit : undefined}
        />
        {selected && props.composer && (
          <Button
            variant="floating"
            className={TERM_QUOTE}
            title={t("quote.title")}
            onClick={() => {
              const pane = { taskId, tabId, leafId }
              void quoteGhosttySelection({ client, surfaceId: activeSurfaceId(), pane, atMenu, refocus })
            }}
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
            <Button variant="link" onClick={() => void bridge?.performAction(activeSurfaceId(), "scroll_to_top")}>
              {terminalText("scrollFirst")}
            </Button>
            <Button variant="link" onClick={() => void bridge?.performAction(activeSurfaceId(), "scroll_to_bottom")}>
              {terminalText("scrollLatest")}
            </Button>
          </div>
        )}
      </div>
      {props.composer && (
        <TermComposer model={props.model} taskId={taskId} tabId={tabId} stranded={!!props.engineExit} />
      )}
    </div>
  )
}
