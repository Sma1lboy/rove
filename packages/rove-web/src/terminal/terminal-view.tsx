import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { useEffect, useRef, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import { macHost } from "../desktop/mac-host.ts"
import { t, useLocale } from "../i18n/index.ts"
import { giveTerminalFocus, terminalMayFocus } from "../keys/esc-interrupt.ts"
import { terminalText } from "../keys/keymap-text.ts"
import { useEveryRow } from "../lib/every-row.ts"
import { covered } from "../lib/focus-trap.ts"
import { useMachineRetry } from "../machines/machine-away.ts"
import type { AppModel } from "../model.ts"
import { exitIsReset } from "../sessions/reset-guard.ts"
import { useNarrow } from "../shell/layout.ts"
import { tabAtMenu } from "../split/tab-at-menu.ts"
import { useStore } from "../store.ts"
import { toast } from "../ui.ts"
import { TERM_BODY, TERM_HOST, TERM_PANE, TERM_QUOTE, TERM_SCROLLED } from "../ui/shell/shell.ts"
import { CtrlDictation, focusedComposer } from "../voice/ctrl-dictation.tsx"
import { talksFirst, useVoiceHosted } from "../voice/dictation-button.tsx"
import { coverEngineInput, useInputCover } from "./composer/input-cover.ts"
import { TermComposer } from "./composer/term-composer.tsx"
import { TermKeyRow } from "./composer/term-key-row.tsx"
import { quoteSelection } from "./composer/term-quote.ts"
import { readClipboardFiles as clipboardFiles, copyGhosttyText as copyText } from "./desktop/desktop-ghostty-io.ts"
import { DesktopGhosttyTerminal } from "./desktop/desktop-ghostty-terminal.tsx"
import { useNativeGhosttyEnabled } from "./desktop/desktop-terminal.ts"
import { MacTerminal } from "./desktop/mac-terminal.tsx"
import { startFailureOf } from "./failure/engine-failure.tsx"
import { useEarlyKeys } from "./input/early-keys.ts"
import { type Notice, SCROLL_PAGE_LINES, type TermHandle, streamKey } from "./term-contract.ts"
import { focusedTerm, registerTerm, termFor } from "./term-control.ts"
import { dropFiles } from "./term-drop.ts"
import { useTermEngine } from "./term-engine.ts"
import { NERD_SYMBOLS_FAMILY, TERMINAL_SYMBOLS_FAMILY } from "./term-look.ts"
import { type EngineExit, TermNotice } from "./term-notice.tsx"
import { type Leased, hasParked, leaseTerminal } from "./term-pool.ts"
import { confirmTerminalReset } from "./terminal-reset.tsx"

export interface TerminalViewProps {
  readonly client: BridgeClient
  readonly model: AppModel
  readonly taskId: string
  readonly tabId: string
  readonly leafId?: string
  readonly engineExit?: EngineExit | null
  readonly usageLimit?: { readonly since: number } | null
  readonly focused?: boolean
  readonly onActivate?: () => void
  readonly onExit?: () => void
  readonly engineProtocol?: string
  readonly composer?: boolean
  readonly shown?: boolean
}

async function pasteClipboardImage(client: BridgeClient, handle: TermHandle): Promise<void> {
  let files: File[]
  try {
    files = await clipboardFiles()
  } catch (err) {
    toast(t("layout.pasteNoAccess", { error: err instanceof Error ? err.message : String(err) }), "error")
    return
  }
  if (files.length === 0) toast(t("layout.pasteNoImage"), "error")
  else await dropFiles(client, handle, files)
}

export function TerminalView(props: TerminalViewProps) {
  const nativeGhostty = useNativeGhosttyEnabled()
  if (nativeGhostty) return <DesktopGhosttyTerminal {...props} />
  return macHost ? <MacTerminal {...props} /> : <WebTerminal {...props} />
}

function WebTerminal(props: TerminalViewProps) {
  const { client, taskId, tabId, leafId } = props
  const termEngine = useTermEngine()
  const row = useEveryRow(props.model).find((t) => t.id === taskId)
  const atMenu = tabAtMenu(row, tabId, leafId)
  useLocale()
  const host = useRef<HTMLDivElement>(null)
  const [notice, setNotice] = useState<Notice>({ kind: "none" })
  const [handle, setHandle] = useState<TermHandle | null>(null)
  const [scrolled, setScrolled] = useState(0)
  const [mounts, setMounts] = useState(0)
  const [revive, setRevive] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null })
  const latest = useRef(props)
  latest.current = props
  useMachineRetry(
    notice.kind === "failed" && notice.away === true && handle !== null && notice,
    () => void handle?.reattach(),
  )
  const inComposer = useStore(focusedComposer) !== null
  useVoiceHosted(client)
  const quiet = props.composer === true && talksFirst(client)
  const quietNow = useRef(quiet)
  quietNow.current = quiet

  // biome-ignore lint/correctness/useExhaustiveDependencies: Retry changes mounts to start the terminal again
  useEffect(() => {
    const el = host.current
    if (!el) return
    let leased: Leased | null = null
    let cancelled = false
    const fontsReady =
      typeof document.fonts?.check === "function" &&
      document.fonts.check('13px "JetBrains Mono"') &&
      document.fonts.check('bold 13px "JetBrains Mono"')
    const fonts = fontsReady
      ? null
      : [
          document.fonts.load('13px "JetBrains Mono"'),
          document.fonts.load('bold 13px "JetBrains Mono"'),
          document.fonts.load(`13px "${TERMINAL_SYMBOLS_FAMILY}"`, "\u23fa"),
        ]
    const mount = () => {
      if (cancelled) return
      void leaseTerminal(
        {
          client,
          host: el,
          taskId,
          tabId,
          leafId,
          engine: termEngine,
          engineProtocol: latest.current.engineProtocol,
          cancelled: () => cancelled,
          shown: () => latest.current.shown !== false,
          focusOnMount: () =>
            latest.current.focused !== false &&
            latest.current.shown !== false &&
            !quietNow.current &&
            terminalMayFocus() &&
            !covered(),
        },
        {
          setNotice,
          onScrolled: setScrolled,
          onFocusChange: (focused) => {
            if (!leased) return
            const { stream } = leased.handle
            if (focused) {
              latest.current.onActivate?.()
              focusedTerm.set(termFor(stream) ?? null)
            } else if (focusedTerm.get()?.stream === stream) focusedTerm.set(null)
          },
          onExit: () => {
            if (!exitIsReset(streamKey(taskId, tabId, leafId))) latest.current.onExit?.()
          },
          copyText,
          pasteImage: async () => {
            if (leased) await pasteClipboardImage(client, leased.handle)
          },
        },
      ).then(
        (taken) => {
          if (cancelled) taken.release()
          else {
            leased = taken
            setHandle(taken.handle)
          }
        },
        (err) => {
          if (!cancelled) setNotice({ kind: "failed", message: err instanceof Error ? err.message : String(err) })
        },
      )
    }
    if (!fonts || termEngine === "ghostty" || hasParked(client, taskId, tabId, leafId, termEngine)) {
      mount()
      if (fonts) {
        void Promise.allSettled(fonts).then(() => {
          if (!cancelled && leased) leased.handle.term.refresh(0, leased.handle.term.rows - 1)
        })
      }
    } else {
      const settled = Promise.allSettled(fonts)
      void Promise.race([settled, new Promise((ok) => window.setTimeout(ok, 80))]).then(mount)
      void settled.then(() => {
        if (!cancelled && leased) leased.handle.term.refresh(0, leased.handle.term.rows - 1)
      })
    }
    if (typeof requestIdleCallback === "function") {
      requestIdleCallback(() => {
        if (!cancelled)
          void document.fonts.load(`13px "${NERD_SYMBOLS_FAMILY}"`, String.fromCodePoint(0xe0a0)).catch(() => {})
      })
    }
    return () => {
      cancelled = true
      setHandle(null)
      leased?.release()
    }
  }, [client, taskId, tabId, leafId, termEngine, mounts])

  useEffect(() => handle?.setEngine(props.engineProtocol), [handle, props.engineProtocol])

  const coverPref = useStore(coverEngineInput)
  const covering = useNarrow() && coverPref && props.composer === true
  const cover = useInputCover(handle, host, props.engineProtocol, covering && notice.kind === "none")

  const [selected, setSelected] = useState(false)
  useEffect(() => {
    if (!handle) return
    setSelected(handle.term.hasSelection())
    const sub = handle.term.onSelectionChange(() => setSelected(handle.term.hasSelection()))
    return () => {
      sub.dispose()
      setSelected(false)
    }
  }, [handle])

  useEffect(() => {
    if (!handle) return
    const { term, stream } = handle
    const control = {
      stream,
      focus: () => term.focus(),
      input: (data: string) => term.input(data, true),
      paste: (text: string) => term.paste(text),
      reattach: () => handle.reattach(),
      scrollPages: (direction: 1 | -1) => handle.scrollLines(direction * SCROLL_PAGE_LINES),
      hasSelection: () => term.hasSelection(),
      copySelection: () => {
        const text = term.getSelection()
        if (text.trim().length === 0) return false
        void copyText(text)
        term.clearSelection()
        return true
      },
      reset: () =>
        confirmTerminalReset(client, taskId, tabId, leafId, { cols: term.cols, rows: term.rows }, async () => {
          await handle.reattach()
          term.focus()
        }),
      size: () => ({ cols: term.cols, rows: term.rows }),
    }
    const off = registerTerm(control)
    if (document.activeElement === term.textarea) focusedTerm.set(control)
    return () => {
      off()
    }
  }, [handle, client, taskId, tabId, leafId])

  const shouldFocus = props.focused === true && props.shown !== false && !quiet
  useEarlyKeys(client, streamKey(taskId, tabId, leafId), handle, {
    mine: shouldFocus,
    failed: notice.kind === "failed",
    asking: atMenu,
  })
  const arrived = useRef<TermHandle | null>(null)
  useEffect(() => {
    if (!handle) return
    const fresh = arrived.current !== handle
    arrived.current = handle
    if (shouldFocus)
      return giveTerminalFocus(streamKey(taskId, tabId, leafId), fresh, () => {
        if (document.activeElement !== handle.term.textarea) handle.term.focus()
      })
    if (props.shown === false && document.activeElement === handle.term.textarea) handle.term.blur()
  }, [shouldFocus, props.shown, handle, taskId, tabId, leafId])

  const ownSession = !leafId || leafId === "leaf-1"
  const [answered, setAnswered] = useState<number | null>(null)
  const answeredExit = props.engineExit?.since === answered
  const [dismissedLimit, setDismissedLimit] = useState<number | null>(null)
  const usageLimit = props.usageLimit && props.usageLimit.since !== dismissedLimit ? props.usageLimit : null
  const reopening = useRef(false)
  const reopen = async (mounted: TermHandle, restartExited: boolean): Promise<void> => {
    if (reopening.current) return
    reopening.current = true
    setRevive({ busy: true, error: null })
    try {
      /* act-ok: 3 revive shows busy */
      await client.request("term.revive", { taskId, tabId, ...(restartExited ? { restartExited } : {}) })
      await Promise.all([mounted.reattach(), props.model.refreshTabsNow(taskId)])
      giveTerminalFocus(streamKey(taskId, tabId, leafId), true, () => mounted.term.focus())
      setAnswered(props.engineExit?.since ?? null)
      setRevive({ busy: false, error: null })
    } catch (err) {
      const known = startFailureOf(err) !== undefined
      if (known) await Promise.all([mounted.reattach(), props.model.refreshTabsNow(taskId)]).catch(() => {})
      setRevive({ busy: false, error: known ? null : err instanceof Error ? err.message : String(err) })
    } finally {
      reopening.current = false
    }
  }

  return (
    <div
      className={TERM_PANE}
      data-stream={streamKey(taskId, tabId, leafId)}
      onDragOver={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length || !handle) return
        e.preventDefault()
        void dropFiles(client, handle, Array.from(e.dataTransfer.files))
      }}
      onPasteCapture={(e) => {
        if (!handle || (e.target as Element).closest("form[data-composer]")) return
        const files = Array.from(e.clipboardData.files)
        if (files.length === 0 && e.clipboardData.getData("text/plain") !== "") return
        e.preventDefault()
        e.stopPropagation()
        void (files.length > 0 ? dropFiles(client, handle, files) : pasteClipboardImage(client, handle))
      }}
    >
      <div className={TERM_BODY} style={cover.extend > 0 ? { overflow: "clip" } : undefined}>
        <div
          className={
            cover.extend > 0
              ? `${TERM_HOST} transition-transform duration-150 ease-snap motion-reduce:transition-none`
              : TERM_HOST
          }
          ref={host}
          style={
            cover.extend > 0
              ? { marginBottom: -cover.extend, transform: cover.lift ? `translateY(${-cover.lift}px)` : undefined }
              : undefined
          }
        />
        <TermNotice
          composer={props.composer}
          notice={notice}
          engineExit={answeredExit ? null : (props.engineExit ?? null)}
          model={props.model}
          taskId={taskId}
          tabId={tabId}
          leafId={leafId}
          revive={revive}
          onReopen={ownSession && handle ? (restartExited) => void reopen(handle, restartExited) : undefined}
          onRetryAttach={() => {
            if (handle) return void handle.reattach()
            setNotice({ kind: "none" })
            setMounts((n) => n + 1)
          }}
          usageLimit={usageLimit !== null}
          onDismissLimit={usageLimit ? () => setDismissedLimit(usageLimit.since) : undefined}
        />
        {selected && props.composer && handle && (
          <Button
            variant="floating"
            className={TERM_QUOTE}
            title={t("quote.title")}
            onClick={() => void quoteSelection(client, handle, { taskId, tabId, leafId }, atMenu)}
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
        {scrolled > 0 && handle && (
          <div className={`mono ${TERM_SCROLLED}`}>
            <span className="text-warning">{terminalText("scrolledBack", { lines: scrolled })}</span>
            <Button variant="link" onClick={() => handle.scrollToTop()}>
              {terminalText("scrollFirst")}
            </Button>
            <Button variant="link" onClick={() => handle.scrollToBottom()}>
              {terminalText("scrollLatest")}
            </Button>
          </div>
        )}
      </div>
      {props.composer && (
        <TermComposer
          model={props.model}
          taskId={taskId}
          tabId={tabId}
          terminal={notice.kind === "none" && !props.engineExit ? handle : null}
          stranded={!!props.engineExit || notice.kind === "exited"}
        />
      )}
      {handle && <TermKeyRow to={handle} atMenu={atMenu} />}
    </div>
  )
}
