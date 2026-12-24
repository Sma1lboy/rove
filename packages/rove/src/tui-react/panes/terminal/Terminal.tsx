import type { FirstPrompt } from "@sma1lboy/rove-core/engine/session/first-prompt.ts"
/** @jsxImportSource @opentui/react */

import type { BoxRenderable } from "@opentui/core"
import { sendFileToMachine } from "@sma1lboy/rove-client/machines/send-file.ts"
import { asAttachmentPaths } from "@sma1lboy/rove-core/lib/node/attachments.ts"
import { requireMachine } from "@sma1lboy/rove-core/machines/forward.ts"
import type { EngineTerminalPresentation } from "@sma1lboy/rove-core/types/terminal-presentation.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { ImeCursorRetention } from "../../../tui/panes/terminal/ime-cursor"
import type { CursorPos, TerminalRow } from "../../../tui/panes/terminal/pty"
import { type PtyRegistry, getDefaultPtyRegistry } from "../../../tui/panes/terminal/registry"
import type { SessionRecovery } from "../../../tui/panes/terminal/session-recovery"
import { isShellMissing } from "../../../tui/panes/terminal/terminal-render"
import {
  FOLLOW_VIEWPORT,
  type ViewportScrollState,
  computeViewport,
  moveViewportScroll,
  resolveViewportScrollOffset,
  viewportCursor,
} from "../../../tui/panes/terminal/viewport"
import { useTheme } from "../../context/theme"
import { useT } from "../../i18n"
import { useDedupedState } from "../../lib/use-deduped-state"
import { useLatest } from "../../lib/use-latest"
import { useDialog } from "../../ui/dialog"
import { type EngineExit, EngineExitBanner, type UsageLimit, UsageLimitBanner } from "./engine-exit-banner"
import { useTerminalBindings } from "./keys"
import { useEngineClipboard } from "./use-terminal-copy"
import { useTerminalGeometry } from "./use-terminal-geometry"
import { useTerminalHostCursor } from "./use-terminal-host-cursor"
import { useTerminalPaint } from "./use-terminal-paint"
import { useTerminalPointerForward } from "./use-terminal-pointer-forward"
import { useTerminalPty } from "./use-terminal-pty"
import { useTerminalReset } from "./use-terminal-reset"
import { useTerminalSelection } from "./use-terminal-selection"

const NO_ROWS: readonly TerminalRow[] = []

export type TerminalProps = {
  cwd: string | null
  taskId: string | null
  machine?: string
  focused?: boolean
  onUserInput?: (data: string) => void
  imeAnchorActive?: boolean
  onRequestFocus?: () => void
  command?: readonly string[]
  initialInput?: string
  firstMessage?: FirstPrompt
  engineBin?: string
  engineVendor?: VendorId
  onExit?: (info?: { deadOnAttach?: boolean }) => void
  resetToken?: number
  registry?: PtyRegistry
  terminalPresentation?: EngineTerminalPresentation
  engineExit?: EngineExit
  usageLimit?: UsageLimit
}

export function Terminal(props: TerminalProps) {
  return <TerminalSession key={props.taskId} {...props} />
}

function TerminalSession(props: TerminalProps) {
  const { theme } = useTheme()
  const t = useT()
  const registry = props.registry ?? getDefaultPtyRegistry()

  const [focusedLocal, setFocusedLocal] = useState(false)
  const focused = props.focused ?? focusedLocal

  const [scrollState, setScrollState] = useState<ViewportScrollState>(FOLLOW_VIEWPORT)

  const { bodyEl, setBodyEl, bodyRows, bodyGeometry, bumpGeomTick, dims, geomTick } = useTerminalGeometry()
  const defaultColors = useMemo(() => {
    const [foregroundR, foregroundG, foregroundB] = theme.text.toInts()
    const [backgroundR, backgroundG, backgroundB] = theme.background.toInts()
    const hex = (r: number, g: number, b: number): `#${string}` =>
      `#${[r, g, b].map((component) => component.toString(16).padStart(2, "0")).join("")}`
    return {
      foreground: hex(foregroundR, foregroundG, foregroundB),
      background: hex(backgroundR, backgroundG, backgroundB),
    }
  }, [theme])
  const alternateScreenStyleRewrites = useMemo(
    () => props.terminalPresentation?.alternateScreenStyleRewrites(defaultColors),
    [props.terminalPresentation, defaultColors],
  )

  const scrollStateRef = useLatest(scrollState)
  const bodyRowsRef = useLatest(bodyRows)
  const bodyGeometryRef = useLatest(bodyGeometry)
  const [imeCursorRetention] = useState(() => new ImeCursorRetention())
  const hasSelectionRef = useRef<() => boolean>(() => false)
  const paintImperativeRef = useRef<(rows: readonly TerminalRow[], cursor: CursorPos | null) => boolean>(() => false)
  const syncHostCursorRef = useRef<(cursor: CursorPos | null) => void>(() => {})
  const appOwnsMouseRef = useRef(false)

  const { pty, frameRef, snapshot, snapshotWindow, wrapped, cursor, exited, acquireError, forceReacquire } =
    useTerminalPty({
      cwd: props.cwd,
      taskId: props.taskId,
      machine: props.machine,
      command: props.command,
      initialInput: props.initialInput,
      firstMessage: props.firstMessage,
      engineBin: props.engineBin,
      engineVendor: props.engineVendor,
      defaultColors,
      alternateScreenStyleRewrites,
      resetToken: props.resetToken,
      onExit: props.onExit,
      onFrame: (frame, livePty) => {
        const scroll = scrollStateRef.current
        if (scroll.fallbackOffset !== 0 || scroll.anchor !== null) return false
        if (hasSelectionRef.current()) return false
        if (livePty.appOwnsMouse !== appOwnsMouseRef.current) return false
        if (!bodyGeometryRef.current) return false
        const range = computeViewport(frame.snapshot.length, bodyRowsRef.current, 0)
        const rows = frame.snapshot.slice(range.start, range.end)
        const vCursor = viewportCursor(frame.cursor, 0, range)
        if (!paintImperativeRef.current(rows.length === 0 ? NO_ROWS : rows, vCursor)) return false
        const nextImeCursor = imeCursorRetention.update(livePty, frame.cursor)
        syncHostCursorRef.current(viewportCursor(nextImeCursor, 0, range))
        return true
      },
      registry,
      bodyGeometry,
      onFreshPty: () => setScrollState(FOLLOW_VIEWPORT),
    })
  appOwnsMouseRef.current = pty?.appOwnsMouse ?? false
  useEngineClipboard(pty)

  const scrollOffset = resolveViewportScrollOffset(snapshot.length, bodyRows, scrollState, snapshotWindow)

  const scrollBy = (lines: number): void => {
    const frame = frameRef.current
    setScrollState((current) =>
      moveViewportScroll(current, frame.snapshot.length, bodyRows, lines, frame.snapshotWindow),
    )
  }

  const { scrollFromPointer, forwardMouse, forwardHover } = useTerminalPointerForward({ pty, bodyEl, scrollBy })

  const visibleRange = useMemo(
    () => computeViewport(snapshot.length, bodyRows, scrollOffset),
    [snapshot.length, bodyRows, scrollOffset],
  )
  const visibleRows = useMemo(() => {
    const rows = snapshot.slice(visibleRange.start, visibleRange.end)
    return rows.length === 0 ? NO_ROWS : rows
  }, [snapshot, visibleRange])
  const visibleCursor = useMemo(
    () => viewportCursor(cursor, scrollOffset, visibleRange),
    [cursor, scrollOffset, visibleRange],
  )
  const imeCursor = imeCursorRetention.update(pty, cursor)
  const visibleImeCursor = useMemo(
    () => viewportCursor(imeCursor, scrollOffset, visibleRange),
    [imeCursor, scrollOffset, visibleRange],
  )

  const selection = useTerminalSelection({
    bodyEl,
    bodyGeometry,
    bodyRows,
    visibleRangeStart: visibleRange.start,
    snapshot,
    snapshotWindow,
    wrapped,
    latestFrame: () => {
      const frame = frameRef.current
      const offset = resolveViewportScrollOffset(
        frame.snapshot.length,
        bodyRowsRef.current,
        scrollStateRef.current,
        frame.snapshotWindow,
      )
      const range = computeViewport(frame.snapshot.length, bodyRowsRef.current, offset)
      return {
        snapshot: frame.snapshot,
        snapshotWindow: frame.snapshotWindow,
        wrapped: frame.wrapped,
        visibleRangeStart: range.start,
      }
    },
    scrollBy: scrollFromPointer,
    appOwnsMouse: pty?.appOwnsMouse ?? false,
  })
  hasSelectionRef.current = selection.hasActiveSelection

  const terminalColors = useMemo(() => {
    const foreground = theme.text.toInts()
    const background = theme.background.toInts()
    return {
      foreground: [foreground[0], foreground[1], foreground[2]],
      background: [background[0], background[1], background[2]],
    } as const
  }, [theme])

  const { setGrid: setSnapshotGrid, paintImperative } = useTerminalPaint({
    visibleRows,
    firstRow: visibleRange.start,
    cols: bodyGeometry?.cols ?? 80,
    selection: selection.selection,
    cursor: visibleCursor,
    focused,
    colors: terminalColors,
  })
  paintImperativeRef.current = paintImperative

  const dialog = useDialog()
  const imeAnchorActive = (props.imeAnchorActive ?? true) && dialog.stack.length === 0
  const unfocusedAttachmentTarget = props.imeAnchorActive === true && dialog.stack.length === 0
  const requestReset = useTerminalReset({
    pty,
    acquireError,
    machine: props.machine,
    cwd: props.cwd,
    taskId: props.taskId,
    bodyGeometry,
    forceReacquire,
    dialog,
  })

  const copySelectionIfAny = (): boolean => {
    if (!selection.selection) return false
    selection.copySelection()
    selection.endDragging()
    selection.clearSelection()
    return true
  }

  useTerminalBindings({
    focused,
    unfocusedAttachmentTarget,
    inputModes: () => pty?.inputModes() ?? { applicationCursorKeys: false, applicationKeypad: false },
    copySelection: copySelectionIfAny,
    write: (data) => {
      if (data === "\x03" && copySelectionIfAny()) return
      if (!pty || pty.killed) return
      pty.write(data)
      props.onUserInput?.(data)
    },
    paste: (text) => {
      if (!pty || pty.killed) return
      const files = props.machine ? asAttachmentPaths(text) : null
      if (!files) return pty.paste(text)
      const entry = requireMachine(props.machine as string)
      void Promise.all(files.map((file) => sendFileToMachine(entry, file)))
        .then((there) => there.join(" "))
        .catch(() => text)
        .then((out) => !pty.killed && pty.paste(out))
    },
    scroll: scrollBy,
    reset: props.engineExit?.onRetry ?? requestReset,
  })

  const syncHostCursor = useTerminalHostCursor({
    pty,
    bodyEl,
    bodyGeometry,
    visibleImeCursor,
    imeAnchorActive,
    dims,
    geomTick,
  })
  syncHostCursorRef.current = syncHostCursor

  const liveRecovery = useCallback(
    (): SessionRecovery => (props.taskId ? registry.get(props.taskId)?.currentRecovery?.() : null) ?? null,
    [registry, props.taskId],
  )
  const [recovery, setRecovery] = useDedupedState<SessionRecovery>(liveRecovery)
  useEffect(() => {
    if (!pty) {
      setRecovery(liveRecovery())
      return
    }
    if (!pty.onRecovery) {
      setRecovery(null)
      return
    }
    return pty.onRecovery(setRecovery)
  }, [pty, liveRecovery])

  return (
    <box
      flexDirection="column"
      flexGrow={1}
      overflow="hidden"
      backgroundColor={theme.background}
      onMouseDown={(evt) => {
        if (!focused) props.onRequestFocus?.()
        if (forwardMouse("down", evt)) return
        if (evt.button !== 0) return
        const cell = selection.cellFromEvent(evt)
        if (!cell) return
        selection.beginSelection(cell)
      }}
      onMouseDrag={(evt) => {
        if (forwardMouse("drag", evt)) return
        selection.dragTo(evt)
      }}
      onMouseMove={forwardHover}
      onMouseUp={(evt) => {
        setFocusedLocal(true)
        if (forwardMouse("up", evt)) return
        if (!selection.isDragging()) return
        selection.endDragging()
        if (selection.selection) {
          selection.copySelection()
        } else {
          selection.clearSelection()
        }
      }}
      onMouseScroll={(evt) => {
        const scroll = evt.scroll
        if (!scroll || (scroll.direction !== "up" && scroll.direction !== "down")) return
        const step = Math.max(1, scroll.delta || 1)
        const lines = scroll.direction === "up" ? -step : step
        const forwarded = scrollFromPointer(lines, evt.x, evt.y, evt.modifiers?.shift === true)
        if (forwarded) selection.noteAppScroll()
      }}
    >
      {recovery !== null && (!exited || recovery === "restored") ? (
        <box flexShrink={0} paddingLeft={1} paddingRight={1}>
          <text fg={recovery === "live" ? theme.textMuted : theme.warning} wrapMode="word">
            {t(`terminal.recovery.${recovery}`)}
          </text>
        </box>
      ) : null}
      {props.engineExit ? (
        <EngineExitBanner {...props.engineExit} onRequestFocus={props.onRequestFocus} />
      ) : props.usageLimit ? (
        <UsageLimitBanner {...props.usageLimit} onRequestFocus={props.onRequestFocus} />
      ) : exited ? (
        <box flexDirection="row" flexShrink={0} paddingLeft={1} paddingRight={1}>
          <text
            fg={theme.error}
            wrapMode="none"
            onMouseUp={(event) => {
              event.stopPropagation()
              if (event.button === 0) requestReset()
            }}
          >
            {pty?.lostMachine
              ? t("terminal.lostMachine", { host: pty.lostMachine })
              : props.machine
                ? t("terminal.exitedThere", { host: props.machine })
                : t("terminal.exited")}
          </text>
        </box>
      ) : null}
      {scrollOffset > 0 ? (
        <box
          position="absolute"
          zIndex={10}
          left={0}
          right={0}
          bottom={0}
          flexDirection="row"
          paddingLeft={1}
          paddingRight={1}
          gap={1}
          onMouseDown={(event) => event.stopPropagation()}
          onMouseUp={(event) => event.stopPropagation()}
          backgroundColor={theme.backgroundElement}
        >
          <text fg={theme.warning} wrapMode="none">
            {t("terminal.scrolledBack", { lines: scrollOffset })}
          </text>
          <text
            fg={theme.info}
            wrapMode="none"
            onMouseUp={(event) => {
              event.stopPropagation()
              if (event.button !== 0) return
              selection.clearSelection()
              scrollBy(-snapshot.length)
              props.onRequestFocus?.()
            }}
          >
            {t("terminal.scrollFirst")}
          </text>
          <text
            fg={theme.info}
            wrapMode="none"
            onMouseUp={(event) => {
              event.stopPropagation()
              if (event.button !== 0) return
              selection.clearSelection()
              setScrollState(FOLLOW_VIEWPORT)
              props.onRequestFocus?.()
            }}
          >
            {t("terminal.scrollLatest")}
          </text>
        </box>
      ) : null}

      <box flexDirection="column" flexGrow={1} overflow="hidden" paddingLeft={1} paddingRight={1}>
        <box
          ref={bodyGeometry ? setBodyEl : (r: BoxRenderable | null) => setBodyEl(r)}
          onSizeChange={bumpGeomTick}
          flexGrow={1}
          overflow="hidden"
        >
          <box flexGrow={1} overflow="hidden" ref={setSnapshotGrid} visible={pty !== null} />
          {pty ? null : (
            <box paddingLeft={1} paddingTop={1} flexDirection="column" gap={0}>
              {acquireError ? (
                <>
                  <text fg={theme.error} wrapMode="word">
                    {isShellMissing(acquireError)
                      ? t("terminal.unavailable.shellMissing")
                      : t("terminal.unavailable.spawnFailed")}
                  </text>
                  <text fg={theme.textMuted} wrapMode="word">
                    {acquireError}
                  </text>
                  <text
                    fg={theme.info}
                    wrapMode="none"
                    onMouseUp={(event) => {
                      event.stopPropagation()
                      if (event.button === 0) requestReset()
                    }}
                  >
                    {t("terminal.unavailable.retry")}
                  </text>
                </>
              ) : (
                <text fg={theme.textMuted}>{t("terminal.noTask")}</text>
              )}
            </box>
          )}
        </box>
      </box>
    </box>
  )
}
