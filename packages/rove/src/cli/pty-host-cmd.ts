import { CURRENT_VERSION } from "@sma1lboy/rove-core/version.ts"
import { resolveRoveSpawn } from "@sma1lboy/rove-daemon/client/daemon-process.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { installDaemonCrashHandlers } from "@sma1lboy/rove-daemon/daemon/infra/crash-log.ts"
import { rotateLogIfNeeded } from "@sma1lboy/rove-daemon/daemon/infra/log-rotate.ts"
import { defaultPtyHostLogPath, defaultPtyHostSocketPath } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import { dropParentAgentSession } from "@sma1lboy/rove-daemon/daemon/pty/pty-env.js"
import { formatPtyHostLine } from "@sma1lboy/rove-daemon/daemon/pty/pty-host-log.ts"
import { startPtyHostServer } from "@sma1lboy/rove-daemon/daemon/pty/pty-server.ts"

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

async function runHandoff(): Promise<void> {
  process.env.ROVE_RPC_TIMEOUT_MS ??= "60000"
  const client = new RoveDaemonClient(defaultPtyHostSocketPath())
  try {
    await client.connect()
    const result = await client.request<{ pid: number; sessions: number }>("pty.handoff")
    console.log(`pty host handed ${result.sessions} live session(s) to pid ${result.pid}`)
  } catch (err) {
    console.error(`rove pty-host handoff: ${err instanceof Error ? err.message : String(err)}`)
    process.exitCode = 1
  } finally {
    client.close()
  }
}
