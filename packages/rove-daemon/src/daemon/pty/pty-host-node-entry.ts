import { join } from "node:path"
import { ROVE_STATE_DIR_BASENAME } from "../../compat-env.ts"
import { rotateLogIfNeeded } from "../infra/log-rotate.ts"
import { defaultDaemonSocketPath, defaultPtyHostLogPath, resolveDaemonHomeDir } from "../infra/paths.ts"
import { type NodePtyJobOptions, nodePtyDriver } from "./pty-driver.ts"
import { dropParentAgentSession } from "./pty-env.js"
import { formatPtyHostLine } from "./pty-host-log.ts"
import { startPtyHostServer } from "./pty-server.ts"
import { ensurePtyJobLauncher } from "./win-pty-job.ts"

async function main(): Promise<void> {
  rotateLogIfNeeded(defaultPtyHostLogPath())

  process.on("uncaughtException", (err) => console.error(formatPtyHostLine("crash", err?.stack ?? String(err))))
  process.on("unhandledRejection", (err) => console.error(formatPtyHostLine("reject", String(err))))
  dropParentAgentSession()

  const log = (event: string, message: string) => console.log(formatPtyHostLine(event, message))
  let job: NodePtyJobOptions | undefined
  let pendingLauncher: Promise<void> | undefined
  pendingLauncher = ensurePtyJobLauncher(join(resolveDaemonHomeDir(), ROVE_STATE_DIR_BASENAME, "bin"))
    .catch((err: unknown) => ({ path: null, reason: String(err) }) as const)
    .then((launcher) => {
      if (launcher.path) job = { launcher: launcher.path, owner: defaultDaemonSocketPath() }
      log("pty", launcher.path ? `session job launcher ${launcher.path}` : `session jobs off: ${launcher.reason}`)
      pendingLauncher = undefined
    })

  const driver = await nodePtyDriver(undefined, undefined, () => job)
  const server = await startPtyHostServer({
    driver,
    log,
    prepareSpawn: () => pendingLauncher,
    version: process.env.ROVE_PTY_HOST_VERSION,
    onStop: () => process.exit(0),
  })
  console.log(formatPtyHostLine("listen", `node host listening on ${server.socketPath}`))

  const shutdown = async (): Promise<void> => {
    await server.close()
    process.exit(0)
  }
  process.once("SIGINT", () => void shutdown())
  process.once("SIGTERM", () => void shutdown())
}

await main()
