import { useEffect, useMemo, useState } from "react"
import { ChatTerminal, type WsStatus } from "../components/ChatTerminal.tsx"
import { ReplayTerminal } from "../components/ReplayTerminal.tsx"
import { resolveHarnessRenderer } from "../lib/harness-renderer.ts"
import {
  DEFAULT_HARNESS_THEME_SNAPSHOT,
  type HarnessThemeSnapshot,
  parseHarnessThemeSnapshot,
  resolveEffectiveHarnessTheme,
} from "../lib/harness-theme.ts"
import { withWebTokenQuery } from "../lib/web-token.ts"

const THEME_FETCH_TIMEOUT_MS = 1_500

function usePrefersDark(): boolean {
  const [prefersDark, setPrefersDark] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-color-scheme: dark)").matches
      : true,
  )
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function")
      return
    const media = window.matchMedia("(prefers-color-scheme: dark)")
    const onChange = (event: MediaQueryListEvent) =>
      setPrefersDark(event.matches)
    setPrefersDark(media.matches)
    media.addEventListener("change", onChange)
    return () => media.removeEventListener("change", onChange)
  }, [])
  return prefersDark
}

function useHarnessTheme(enabled: boolean): {
  snapshot: HarnessThemeSnapshot
  ready: boolean
} {
  const [snapshot, setSnapshot] = useState<HarnessThemeSnapshot>(
    DEFAULT_HARNESS_THEME_SNAPSHOT,
  )
  const [ready, setReady] = useState(!enabled)

  useEffect(() => {
    if (!enabled) {
      setReady(true)
      return
    }
    let disposed = false
    const controller = new AbortController()
    const timer = window.setTimeout(
      () => controller.abort(),
      THEME_FETCH_TIMEOUT_MS,
    )
    void (async () => {
      try {
        const res = await fetch(withWebTokenQuery("/pty/theme"), {
          signal: controller.signal,
          cache: "no-store",
        })
        if (res.ok) {
          const parsed = parseHarnessThemeSnapshot(await res.json())
          if (!disposed && parsed) setSnapshot(parsed)
        }
      } catch {
        // silent-catch-ok: fall back to default dark harness theme when sidecar endpoint is unreachable
      } finally {
        window.clearTimeout(timer)
        if (!disposed) setReady(true)
      }
    })()

    if (typeof EventSource === "undefined") {
      return () => {
        disposed = true
        window.clearTimeout(timer)
        controller.abort()
      }
    }

    const source = new EventSource(withWebTokenQuery("/pty/theme/stream"))
    source.onmessage = (event) => {
      if (disposed) return
      try {
        const parsed = parseHarnessThemeSnapshot(JSON.parse(event.data))
        if (parsed) setSnapshot(parsed)
      } catch {
        // silent-catch-ok: ignore malformed SSE frame
      }
    }

    return () => {
      disposed = true
      window.clearTimeout(timer)
      controller.abort()
      source.close()
    }
  }, [enabled])

  return { snapshot, ready }
}

export function PtyHarness() {
  const namedRun = new URLSearchParams(window.location.search)
    .get("run")
    ?.replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 48)
  const [runId] = useState(() => namedRun || `live-${Date.now().toString(36)}`)
  const renderer = resolveHarnessRenderer(
    new URLSearchParams(window.location.search),
  )
  const wallpaperParam = new URLSearchParams(window.location.search).get(
    "wallpaper",
  )
  const wallpaper = wallpaperParam?.startsWith("/") ? wallpaperParam : null
  const hostbgParam = new URLSearchParams(window.location.search).get("hostbg")
  const hostbg =
    hostbgParam && /^#[0-9a-fA-F]{6}$/.test(hostbgParam) ? hostbgParam : null
  const sessionId = `visual-${runId}`
  const replay = new URLSearchParams(window.location.search).has("replay")
  const replayScale = Number(
    new URLSearchParams(window.location.search).get("scale") ?? "1",
  )
  const framed = !namedRun && !replay
  const transparent = wallpaper !== null || hostbg !== null
  const prefersDark = usePrefersDark()
  const { snapshot, ready: themeReady } = useHarnessTheme(!replay)
  const resolvedTheme = useMemo(
    () =>
      resolveEffectiveHarnessTheme(snapshot, prefersDark, {
        transparent,
        hostBackground: hostbg ?? undefined,
      }),
    [snapshot, prefersDark, transparent, hostbg],
  )
  const [status, setStatus] = useState<WsStatus>("connecting")
  const [buffer, setBuffer] = useState("")
  useEffect(() => {
    if (namedRun || replay) return
    const close = () =>
      navigator.sendBeacon(
        withWebTokenQuery("/pty/close"),
        JSON.stringify({ tab: sessionId }),
      )
    window.addEventListener("pagehide", close)
    return () => window.removeEventListener("pagehide", close)
  }, [namedRun, replay, sessionId])

  return (
    <div
      data-testid="opentui-harness"
      data-pty-status={status}
      data-theme-mode={resolvedTheme.effectiveMode}
      style={{
        position: "fixed",
        inset: 0,
        padding: framed ? 10 : 0,
        background: wallpaper
          ? `#0F0E0D url("${wallpaper}") center/cover no-repeat`
          : resolvedTheme.pageBackground,
      }}
    >
      {transparent ? (
        <style>
          {".xterm-viewport{background-color:transparent !important}"}
        </style>
      ) : null}
      {replay ? (
        <ReplayTerminal
          renderer={renderer}
          transparent={transparent}
          hostBackground={hostbg ?? undefined}
          scale={replayScale >= 1 && replayScale <= 4 ? replayScale : 1}
        />
      ) : themeReady ? (
        <>
          <ChatTerminal
            tabId={sessionId}
            taskId={sessionId}
            mode="shell"
            testId="opentui-terminal"
            renderer={renderer}
            transparent={transparent}
            hostBackground={hostbg ?? undefined}
            terminalTheme={resolvedTheme.xtermTheme}
            themeMode={resolvedTheme.effectiveMode}
            onStatusChange={setStatus}
            onBufferChange={setBuffer}
          />
          <pre data-testid="opentui-buffer" style={{ display: "none" }}>
            {buffer}
          </pre>
        </>
      ) : null}
    </div>
  )
}
