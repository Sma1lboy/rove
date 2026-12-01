import { CURRENT_VERSION } from "@sma1lboy/rove-core/version.ts"
import { installDaemonCrashHandlers } from "@sma1lboy/rove-daemon/daemon/crash-log"
import { rotateLogIfNeeded } from "@sma1lboy/rove-daemon/daemon/log-rotate"
import { defaultPtyHostLogPath } from "@sma1lboy/rove-daemon/daemon/paths"
import { dropParentAgentSession } from "@sma1lboy/rove-daemon/daemon/pty-env"
import { formatPtyHostLine } from "@sma1lboy/rove-daemon/daemon/pty-host-log"
import { startPtyHostServer } from "@sma1lboy/rove-daemon/daemon/pty-server"

export async function runPtyHostSubcommand(_argv: readonly string[]): Promise<void> {
  rotateLogIfNeeded(defaultPtyHostLogPath())

  installDaemonCrashHandlers()
  dropParentAgentSession()

  const server = await startPtyHostServer({
    log: (event, message) => console.log(formatPtyHostLine(event, message)),
    version: CURRENT_VERSION,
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
