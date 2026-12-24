import { t } from "@sma1lboy/rove-core/i18n/index.ts"
import { CURRENT_VERSION } from "@sma1lboy/rove-core/version.ts"
import { resolveRoveSpawn } from "@sma1lboy/rove-daemon/client/daemon-process.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { installDaemonCrashHandlers } from "@sma1lboy/rove-daemon/daemon/infra/crash-log.ts"
import { rotateLogIfNeeded } from "@sma1lboy/rove-daemon/daemon/infra/log-rotate.ts"
import { defaultPtyHostLogPath, defaultPtyHostSocketPath } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import { dropParentAgentSession } from "@sma1lboy/rove-daemon/daemon/pty/pty-env.js"
import { formatPtyHostLine } from "@sma1lboy/rove-daemon/daemon/pty/pty-host-log.ts"
import { startPtyHostServer } from "@sma1lboy/rove-daemon/daemon/pty/pty-server.ts"

export const PTY_HOST_USAGE = [
  "Usage: rove pty-host [handoff]",
  "",
  "Runs the process that owns every terminal and engine session, in the foreground.",
  "Rove starts it itself when a session needs it.",
  "",
  "Commands:",
  "  handoff   Move the running sessions to a new host process, so an updated Rove takes over",
  "",
].join("\n")

export async function runPtyHostSubcommand(argv: readonly string[]): Promise<void> {
  if (argv[0] === "handoff") return runHandoff()
  rotateLogIfNeeded(defaultPtyHostLogPath())

  installDaemonCrashHandlers()
  dropParentAgentSession()

  const server = await startPtyHostServer({
    log: (event, message) => console.log(formatPtyHostLine(event, message)),
    version: CURRENT_VERSION,
    handoffCommand: () => resolveRoveSpawn(["pty-host"]),
    onStop: () => process.exit(0),
  })
  console.log(formatPtyHostLine("listen", `v${CURRENT_VERSION} listening on ${server.socketPath}`))

  const shutdown = async (signal: string) => {
    console.log(formatPtyHostLine("signal", `${signal} received — closing host, frozen sessions kept`))
    await server.close()
    process.exit(0)
  }
  process.once("SIGINT", () => void shutdown("SIGINT"))
  process.once("SIGTERM", () => void shutdown("SIGTERM"))
}

const SETTLE_MS = 1500

interface ListedSessions {
  readonly sessions: readonly { readonly key: string; readonly pid: number | null; readonly alive: boolean }[]
}

export async function handOffSessions(
  socketPath: string,
): Promise<{ readonly pid: number; readonly kept: number; readonly lost: readonly string[] }> {
  const client = new RoveDaemonClient(socketPath)
  let before: ListedSessions
  let pid: number
  try {
    await client.connect()
    before = await client.request<ListedSessions>("pty.list")
    pid = (await client.request<{ pid: number }>("pty.handoff")).pid
  } finally {
    client.close()
  }
  await new Promise((resolve) => setTimeout(resolve, SETTLE_MS))
  const successor = new RoveDaemonClient(socketPath)
  try {
    await successor.connect()
    const { sessions } = await successor.request<ListedSessions>("pty.list")
    const alive = new Map(sessions.filter((s) => s.alive).map((s) => [s.key, s.pid]))
    const moved = before.sessions.filter((s) => s.alive && !s.key.startsWith("::"))
    const lost = moved.filter((s) => alive.get(s.key) !== s.pid).map((s) => s.key)
    return { pid, kept: moved.length - lost.length, lost }
  } finally {
    successor.close()
  }
}

async function runHandoff(): Promise<void> {
  process.env.ROVE_RPC_TIMEOUT_MS ??= "60000"
  try {
    const { pid, kept, lost } = await handOffSessions(defaultPtyHostSocketPath())
    console.log(t("update.handoff.moved", { count: kept, pid }))
    if (lost.length === 0) return
    console.error(t("update.handoff.lost", { count: lost.length, list: lost.join(", ") }))
  } catch (err) {
    console.error(`rove pty-host handoff: ${err instanceof Error ? err.message : String(err)}`)
  }
  process.exitCode = 1
}
