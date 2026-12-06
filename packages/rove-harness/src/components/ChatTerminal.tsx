import { FitAddon } from "@xterm/addon-fit"
import type { Terminal } from "@xterm/xterm"
import { useEffect, useRef, useState } from "react"
import {
  buildTerminalTheme,
  loadTerminalFont,
  openHarnessTerminal,
  wireColorSchemeProtocol,
} from "../lib/harness-terminal.ts"
import {
  DEFAULT_DARK_XTERM_THEME,
  type HarnessThemeMode,
  type HarnessXtermTheme,
} from "../lib/harness-theme.ts"
import { type PtyMode, ptyUrl } from "../lib/terminal.ts"
import type { TerminalRendererMode } from "../lib/terminal-renderer.ts"

const PTY_DECODER = new TextDecoder()

export type WsStatus = "connecting" | "open" | "closed"

type ChatTerminalProps = {
  tabId: string
  taskId: string
  mode: PtyMode
  testId?: string
  renderer?: TerminalRendererMode
  transparent?: boolean
  hostBackground?: string
  terminalTheme?: Readonly<HarnessXtermTheme>
  themeMode?: HarnessThemeMode
  onStatusChange?: (status: WsStatus) => void
  onBufferChange?: (text: string) => void
}

function visibleBufferText(term: Terminal): string {
  const buffer = term.buffer.active
  const start = buffer.viewportY
  const end = Math.min(buffer.length, start + term.rows)
  const lines: string[] = []
  for (let index = start; index < end; index += 1) {
    lines.push(buffer.getLine(index)?.translateToString(true) ?? "")
  }
  return lines.join("\n")
}

export function ChatTerminal({
  tabId,
  taskId,
  mode,
  testId,
  renderer = "automatic",
  transparent = false,
  hostBackground,
  terminalTheme = DEFAULT_DARK_XTERM_THEME,
  themeMode = "dark",
  onStatusChange,
  onBufferChange,
}: ChatTerminalProps) {
  const ref = useRef<HTMLDivElement>(null)
  const wsRef = useRef<WebSocket | null>(null)
  const termRef = useRef<Terminal | null>(null)
  const colorSchemeRef = useRef<ReturnType<
    typeof wireColorSchemeProtocol
  > | null>(null)
  const themeRef = useRef<Readonly<HarnessXtermTheme>>(terminalTheme)
  const themeModeRef = useRef<HarnessThemeMode>(themeMode)
  const appliedThemeRef = useRef<{
    background: string
    mode: HarnessThemeMode
  } | null>(null)
  themeRef.current = terminalTheme
  themeModeRef.current = themeMode
  const [status, setStatus] = useState<WsStatus>("connecting")
  const [epoch, setEpoch] = useState(0)

  // biome-ignore lint/correctness/useExhaustiveDependencies: `epoch` is a deliberate trigger — bumping it tears down + re-attaches to the same server-side PTY (Reattach). It isn't read in the body, so biome thinks it's extraneous, but removing it would break reattach.
  useEffect(() => {
    let disposed = false
    const el = ref.current
    if (!el) return

    let term: Terminal | null = null
    let ws: WebSocket | null = null
    let resizeObserver: ResizeObserver | null = null
    let bufferFrame: number | null = null
    let colorScheme: ReturnType<typeof wireColorSchemeProtocol> | null = null
    setStatus("connecting")
    onStatusChange?.("connecting")

    const publishBuffer = (): void => {
      if (!term || !onBufferChange || bufferFrame !== null) return
      bufferFrame = requestAnimationFrame(() => {
        bufferFrame = null
        if (!disposed && term) onBufferChange(visibleBufferText(term))
      })
    }

    void (async () => {
      await loadTerminalFont()
      if (disposed) return

      const initialTheme = themeRef.current
      const initialMode = themeModeRef.current
      term = openHarnessTerminal(el, {
        renderer,
        transparent,
        hostBackground,
        terminalTheme: initialTheme,
        cursorBlink: true,
      })
      termRef.current = term
      appliedThemeRef.current = {
        background: initialTheme.background,
        mode: initialMode,
      }
      const fit = new FitAddon()
      term.loadAddon(fit)
      try {
        fit.fit()
      } catch {
        // silent-catch-ok: hidden/zero-size element during initial mount before ResizeObserver fires
      }

      ws = new WebSocket(ptyUrl(tabId, taskId, mode, term.cols, term.rows))
      wsRef.current = ws
      ws.binaryType = "arraybuffer"
      const sendToPty = (data: string): void => {
        if (ws?.readyState === WebSocket.OPEN) ws.send(data)
      }
      colorScheme = wireColorSchemeProtocol(
        term,
        () => themeModeRef.current,
        sendToPty,
      )
      colorSchemeRef.current = colorScheme
      ws.onopen = () => {
        if (!disposed) {
          setStatus("open")
          onStatusChange?.("open")
        }
      }
      ws.onmessage = (e) => {
        if (disposed) return
        const data =
          typeof e.data === "string"
            ? e.data
            : PTY_DECODER.decode(e.data as ArrayBuffer)
        term?.write(data, publishBuffer)
      }
      ws.onclose = (event) => {
        if (!disposed) {
          const reason = event.reason ? `: ${event.reason}` : ""
          term?.writeln(
            `\r\n[detached${reason} — reattach below]`,
            publishBuffer,
          )
          setStatus("closed")
          onStatusChange?.("closed")
        }
      }
      term.onData(sendToPty)

      const sendResize = (): void => {
        if (!term) return
        try {
          fit.fit()
        } catch {
          return
        }
        if (ws?.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: "resize",
              cols: term.cols,
              rows: term.rows,
            }),
          )
        }
      }
      resizeObserver = new ResizeObserver(() => sendResize())
      resizeObserver.observe(el)
    })()

    return () => {
      disposed = true
      resizeObserver?.disconnect()
      if (bufferFrame !== null) cancelAnimationFrame(bufferFrame)
      colorScheme?.dispose()
      colorSchemeRef.current = null
      ws?.close()
      term?.dispose()
      termRef.current = null
      appliedThemeRef.current = null
      wsRef.current = null
    }
  }, [
    tabId,
    taskId,
    mode,
    epoch,
    renderer,
    transparent,
    hostBackground,
    onStatusChange,
    onBufferChange,
  ])

  useEffect(() => {
    const term = termRef.current
    if (!term) return
    term.options.theme = buildTerminalTheme(
      terminalTheme,
      transparent,
      hostBackground,
    )
    const prev = appliedThemeRef.current
    appliedThemeRef.current = {
      background: terminalTheme.background,
      mode: themeMode,
    }
    if (
      prev &&
      (prev.mode !== themeMode || prev.background !== terminalTheme.background)
    ) {
      colorSchemeRef.current?.notifyModeChange(themeMode)
    }
  }, [terminalTheme, themeMode, transparent, hostBackground])

  return (
    <div className="flex h-full w-full flex-col">
      <div
        ref={ref}
        data-testid={testId}
        data-pty-status={testId ? status : undefined}
        className="min-h-0 w-full flex-1 overflow-hidden"
      />
      {status === "closed" ? (
        <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-t border-line bg-surface px-2">
          <span className="min-w-0 flex-1 truncate text-[11px] text-rove-yellow">
            detached — the session keeps running
          </span>
          <button
            type="button"
            onClick={() => setEpoch((cur) => cur + 1)}
            className="flex shrink-0 items-center gap-1.5 border border-line bg-bg px-2 py-1 text-[11px] text-muted transition-colors hover:border-primary hover:text-fg"
          >
            <svg
              width={11}
              height={11}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
              <path d="M21 3v5h-5" />
            </svg>
            Reattach
          </button>
        </div>
      ) : null}
    </div>
  )
}
