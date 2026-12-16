import { useEffect, useRef, useState } from "react"
import { t, useLocale } from "../../i18n/index.ts"
import { terminalText } from "../../keys/keymap-text.ts"
import { useStore } from "../../store.ts"
import { Button } from "../../ui/button.tsx"
import { TERM_BODY, TERM_HOST, TERM_PANE, TERM_QUOTE, TERM_SCROLLED } from "../../ui/shell.ts"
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
import { useGhosttyRevive, useGhosttySurface } from "./desktop-ghostty-surface.ts"
import { desktopTerminal } from "./desktop-terminal.ts"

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
  const [surfaceId] = useState(() => `gt-${crypto.randomUUID()}`)
  const typing = useRef<ReturnType<typeof attachGhosttyInput> | null>(null)
  const [hold] = useState(() => createCopyHold((text) => void copyGhosttyText(text)))
  const expected = streamKey(taskId, tabId, leafId)

  useGhosttySurface({
    client,
    taskId,
    tabId,
    leafId,
    expected,
    surfaceId,
    hostRef,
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

  useEffect(() => {
    if (props.focused && !quiet && imeRef.current && document.activeElement !== imeRef.current) {
      imeRef.current.focus({ preventScroll: true })
    }
  }, [props.focused, quiet])

  const ownSession = !leafId || leafId === "leaf-1"
  const { revive, answeredExit, usageLimit, dismissLimit, reopen } = useGhosttyRevive({
    client,
    taskId,
    tabId,
    surfaceId,
    engineExit: props.engineExit,
    usageLimit: props.usageLimit,
  })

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
            onKeyDown={(e) =>
              handleGhosttyKeyDown(e, {
                client,
                taskId,
                surfaceId,
                bridge,
                hold,
                typing: typing.current,
                selected,
                copySelected,
                refocus,
              })
            }
            onKeyUp={(e) => handleGhosttyKeyUp(e, { surfaceId, bridge, typing: typing.current })}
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
          onDismissLimit={usageLimit ? dismissLimit : undefined}
        />
        {selected && props.composer && (
          <Button
            variant="floating"
            className={TERM_QUOTE}
            title={t("quote.title")}
            onClick={() => void quoteGhosttySelection({ surfaceId, taskId, tabId, atMenu, refocus })}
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
