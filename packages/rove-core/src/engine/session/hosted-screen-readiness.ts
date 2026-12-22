import type { PtyPeekResult } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { Terminal } from "@xterm/headless"
import type { ScreenRow } from "../../types/screen-chat.ts"
import { screenRows } from "../screen/screen-rows.ts"
import { type EngineScreenManifest, classifyScreen } from "../screen/screen-state.ts"
import type { HostedSessionRpc } from "./hosted-session.ts"

export async function awaitUnblockedScreen(
  rpc: HostedSessionRpc,
  key: string,
  manifest: EngineScreenManifest,
  opts: { timeoutMs: number; intervalMs: number; sleep: (ms: number) => Promise<void> },
): Promise<boolean> {
  const deadline = Date.now() + opts.timeoutMs
  const untilIdle = manifest.rules.some((rule) => rule.state === "idle")
  let state: ReturnType<typeof classifyScreen> = null
  for (;;) {
    const screen = await hostedScreen(rpc, key)
    if (screen === null) return false
    state = classifyScreen(manifest, screen)
    if (state !== "blocked" && (!untilIdle || state === "idle")) return true
    if (Date.now() >= deadline) return untilIdle && state !== "blocked"
    await opts.sleep(opts.intervalMs)
  }
}

async function readHostedTerminal<T>(
  rpc: HostedSessionRpc,
  key: string,
  read: (terminal: Terminal) => T,
): Promise<T | null> {
  const { Terminal } = await import("@xterm/headless")
  const peek = await rpc.request<PtyPeekResult>("pty.peek", { key, preamble: true })
  if (!peek.alive) return null
  const terminal = new Terminal({
    cols: peek.cols ?? 80,
    rows: peek.rows ?? 24,
    allowProposedApi: true,
    scrollback: 0,
  })
  try {
    const bytes = Buffer.from(peek.data, "base64")
    if (bytes.length) await new Promise<void>((resolve) => terminal.write(bytes, resolve))
    return read(terminal)
  } finally {
    terminal.dispose()
  }
}

export const hostedScreenRows = (rpc: HostedSessionRpc, key: string): Promise<ScreenRow[] | null> =>
  readHostedTerminal(rpc, key, screenRows)

export const hostedScreen = (rpc: HostedSessionRpc, key: string): Promise<string | null> =>
  readHostedTerminal(rpc, key, (terminal) => {
    const buffer = terminal.buffer.active
    return Array.from(
      { length: terminal.rows },
      (_, row) => buffer.getLine(buffer.baseY + row)?.translateToString(true) ?? "",
    ).join("\n")
  })
