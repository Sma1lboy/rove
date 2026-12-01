import { createFileRoute } from "@tanstack/react-router"
import { useEffect, useState } from "react"
import { ChatTerminal, type WsStatus } from "../components/ChatTerminal.tsx"
import { ReplayTerminal } from "../components/ReplayTerminal.tsx"
import { resolveHarnessRenderer } from "../lib/harness-renderer.ts"
import { withWebTokenQuery } from "../lib/web-token.ts"

function PtyHarness() {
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
      style={{
        position: "fixed",
        inset: 0,
        padding: framed ? 10 : 0,
        background: wallpaper
          ? `#0F0E0D url("${wallpaper}") center/cover no-repeat`
          : (hostbg ?? "#141413"),
      }}
    >
      {wallpaper || hostbg ? (
        <style>
          {".xterm-viewport{background-color:transparent !important}"}
        </style>
      ) : null}
      {replay ? (
        <ReplayTerminal
          renderer={renderer}
          transparent={wallpaper !== null || hostbg !== null}
          hostBackground={hostbg ?? undefined}
          scale={replayScale >= 1 && replayScale <= 4 ? replayScale : 1}
        />
      ) : (
        <>
          <ChatTerminal
            tabId={sessionId}
            taskId={sessionId}
            mode="shell"
            testId="opentui-terminal"
            renderer={renderer}
            transparent={wallpaper !== null || hostbg !== null}
            hostBackground={hostbg ?? undefined}
            onStatusChange={setStatus}
            onBufferChange={setBuffer}
          />
          <pre data-testid="opentui-buffer" style={{ display: "none" }}>
            {buffer}
          </pre>
        </>
      )}
    </div>
  )
}

export const Route = createFileRoute("/harness")({ component: PtyHarness })
