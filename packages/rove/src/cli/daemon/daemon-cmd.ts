import { existsSync } from "node:fs"
import { setTimeout as delay } from "node:timers/promises"
import { SUBCOMMAND_VERBS } from "@sma1lboy/rove-api/cli/subcommands.ts"
import { refreshBots } from "@sma1lboy/rove-core/bots/session.ts"
import type { ChatConnector } from "@sma1lboy/rove-core/connectors/chat-connector.ts"
import { keepSharedRoveCliShim } from "@sma1lboy/rove-core/engine/core/rove-cli-shim.ts"
import { cancelAllLogins } from "@sma1lboy/rove-core/github/login.ts"
import { refreshOutdatedSkills } from "@sma1lboy/rove-core/lib/node/skill-install.ts"
import { argvHasFlag, hasHelpFlag, switchFlag } from "@sma1lboy/rove-core/lib/pure/argv.ts"
import { RELAY_PREAMBLE } from "@sma1lboy/rove-core/machines/relay-preamble.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { migrateRoveDaemonStateLayout } from "@sma1lboy/rove-core/state/layout-migration.ts"
import { CURRENT_VERSION } from "@sma1lboy/rove-core/version.ts"
import { daemonSpawnReason, restartDaemon } from "@sma1lboy/rove-daemon/client/daemon-process.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { FOREIGN_HOME_STOP_REFUSED } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import {
  installDaemonCrashHandlers,
  logDaemonError,
  logDaemonInfo,
} from "@sma1lboy/rove-daemon/daemon/infra/crash-log.ts"
import { rotateLogIfNeeded } from "@sma1lboy/rove-daemon/daemon/infra/log-rotate.ts"
import {
  defaultDaemonLogPath,
  defaultDaemonPidPath,
  defaultDaemonSocketPath,
  resolveDaemonHomeDir,
} from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import { dropParentAgentSession } from "@sma1lboy/rove-daemon/daemon/pty/pty-env.js"
import { foreignHomeMessage, foreignHomeOf } from "@sma1lboy/rove-daemon/daemon/runtime/lifecycle.ts"
import { readPidFile, startDaemonServer } from "@sma1lboy/rove-daemon/daemon/runtime/server.ts"
import { startChatConnectors } from "../../connectors/registry.ts"
import { daemonRuntime } from "../../core/daemon-runtime.ts"
import { type RoveCore, createRoveCore } from "../../core/index.ts"
import { sweepIndexLeftovers } from "../../orchestrator/index/sweep.ts"
import { resolveModBinPath } from "../mod/mod-bin-path.ts"

const CLI_NAME = ROVE_PRODUCT_NAME

function printDaemonUsage(out: Pick<typeof process.stderr, "write">): void {
  out.write(
    [
      `Usage: ${CLI_NAME} daemon <command>`,
      "",
      "Commands:",
      "  status     Print the running daemon's status JSON (default)",
      "  start      Run the daemon in the foreground (this process becomes it)",
      "             --resident: never idle-stop when the last TUI leaves (headless host)",
      "  stop       Ask the running daemon to shut down",
      "  restart    Stop the daemon (graceful → SIGTERM → SIGKILL) and respawn it",
      "  autostart  Start the daemon, resident, when you log in: autostart [on|off]",
      "",
    ].join("\n"),
  )
}

async function runDaemonRelay(flags: readonly string[]): Promise<never> {
  const badRelay = flags.find((flag) => flag !== "--pty" && flag !== "--preamble")
  if (badRelay !== undefined) {
    process.stderr.write(`${CLI_NAME} daemon relay: bad option "${badRelay}"\n\n`)
    printDaemonUsage(process.stderr)
    process.exit(2)
  }
  const pty = argvHasFlag(flags, "--pty")
  const { ensureDaemonReachable } = await import("@sma1lboy/rove-daemon/client/daemon-process.ts")
  const { ensurePtyHostReachable } = await import("@sma1lboy/rove-daemon/client/pty-process.ts")
  const target = pty ? await ensurePtyHostReachable() : await ensureDaemonReachable(undefined, "autospawn")
  const { connect } = await import("node:net")
  const socket = connect(target)
  if (argvHasFlag(flags, "--preamble")) process.stdout.write(RELAY_PREAMBLE)
  process.stdin.pipe(socket)
  socket.pipe(process.stdout)
  await new Promise<void>((resolve) => {
    socket.on("close", () => resolve())
    process.stdin.on("end", () => socket.end())
  })
  process.exit(0)
}

async function runDaemonStatus(flags: readonly string[], socketPath: string, pidPath: string): Promise<void> {
  const asJson = argvHasFlag(flags, "--json")
  const client = new RoveDaemonClient(socketPath)
  try {
    const status = await client.request<Record<string, unknown>>("daemon.status")
    console.log(JSON.stringify({ ...status, relayPreamble: true }, null, 2))
  } catch {
    const pid = await readPidFile(pidPath)
    if (asJson) {
      console.log(JSON.stringify({ running: false, socketPath, stalePid: pid ?? null }, null, 2))
    } else if (pid) {
      console.log(`${CLI_NAME} daemon: no daemon socket at ${socketPath} (stale pidfile pid=${pid})`)
    } else {
      console.log(`${CLI_NAME} daemon: no daemon running at ${socketPath}`)
    }
    process.exitCode = 1
  } finally {
    client.close()
  }
}

async function runDaemonStop(socketPath: string): Promise<void> {
  const client = new RoveDaemonClient(socketPath)
  let requested = false
  try {
    const foreign = await foreignHomeOf(client)
    if (foreign !== null) {
      console.error(`${CLI_NAME} daemon: ${foreignHomeMessage(foreign, socketPath)}`)
      process.exitCode = 1
      return
    }
    await client.request("daemon.stop", { homeDir: resolveDaemonHomeDir() })
    requested = true
  } catch (err) {
    if (err instanceof Error && err.name === FOREIGN_HOME_STOP_REFUSED) {
      console.error(`${CLI_NAME} daemon: ${err.message}`)
      process.exitCode = 1
      return
    }
    console.log(`${CLI_NAME} daemon: no daemon running at ${socketPath}`)
  } finally {
    client.close()
  }
  if (requested) {
    const deadline = Date.now() + 3_000
    while (existsSync(socketPath) && Date.now() < deadline) {
      await delay(25)
    }
    console.log(`${CLI_NAME} daemon: stop requested`)
  }
}

async function runDaemonStart(socketPath: string, pidPath: string, resident: boolean): Promise<void> {
  rotateLogIfNeeded(defaultDaemonLogPath())

  installDaemonCrashHandlers()
  dropParentAgentSession()

  logDaemonInfo("boot", `daemon starting — ${daemonSpawnReason()} (pid ${process.pid}, v${CURRENT_VERSION})`)
  keepSharedRoveCliShim()

  let core: RoveCore | undefined
  let connectors: readonly ChatConnector[] = []
  let relayHost: { stop(): void; keepAlive(): boolean } | null = null
  const server = await startDaemonServer(
    async () => {
      const migration = migrateRoveDaemonStateLayout()
      for (const warning of migration.warnings) console.error(`[rove] daemon state migration will retry: ${warning}`)
      core = await createRoveCore()
      const swept = sweepIndexLeftovers(core.store.stateDir)
      if (swept.lock || swept.tmp.length > 0) {
        console.error(
          `[rove] swept crash leftovers in ${core.store.stateDir}: ` +
            `${swept.tmp.length} orphaned staging file(s) (${swept.tmpBytes} bytes)` +
            `${swept.lock ? ", stale task-index lockfile" : ""}`,
        )
      }
      return core.orchestrator
    },
    {
      runtime: daemonRuntime,
      socketPath,
      pidPath,
      mods: { binPath: resolveModBinPath() },
      keepAlive: () => connectors.some((connector) => connector.keepAlive()) || (relayHost?.keepAlive() ?? false),
      resident,
      onStop: async () => {
        cancelAllLogins()
        relayHost?.stop()
        for (const connector of connectors) connector.stop()
        await core?.close()
      },
    },
  )
  console.log(`${CLI_NAME} daemon: listening on ${server.socketPath}`)
  relayHost = await startRelayHost(server.socketPath, () => server.reevaluateIdle())
  try {
    for (const { target, error } of refreshOutdatedSkills()) {
      if (error) logDaemonError("skill-refresh", new Error(`${target.dir}: ${error}`))
      else logDaemonInfo("skill-refresh", `refreshed ${target.dir}`)
    }
  } catch (err) {
    logDaemonError("skill-refresh", err)
  }
  const bots = new RoveDaemonClient(server.socketPath)
  await refreshBots(bots)
    .catch((err) => logDaemonError("bot-refresh", err))
    .finally(() => bots.close())
  connectors = await startChatConnectors({
    socketPath: server.socketPath,
    log: logDaemonInfo,
    keepAliveChanged: () => server.reevaluateIdle(),
  })

  const shutdown = async () => {
    await server.close()
    process.exit(0)
  }
  process.once("SIGINT", () => void shutdown())
  process.once("SIGTERM", () => void shutdown())
}

async function startRelayHost(
  socketPath: string,
  onChange: () => void,
): Promise<{ stop(): void; keepAlive(): boolean } | null> {
  try {
    const [{ startMachineRelayHost }, { relayGate }, { defaultPtyHostSocketPath }, { ensurePtyHostReachable }] =
      await Promise.all([
        import("@sma1lboy/rove-core/machines/relay/host.ts"),
        import("../../machines/relay-gate.ts"),
        import("@sma1lboy/rove-daemon/daemon/infra/paths.ts"),
        import("@sma1lboy/rove-daemon/client/pty-process.ts"),
      ])
    return startMachineRelayHost({
      daemonSocket: socketPath,
      ptySocket: defaultPtyHostSocketPath(),
      ensurePty: ensurePtyHostReachable,
      authorize: relayGate(),
      log: (line) => logDaemonInfo("machine-relay", line),
      onChange,
    })
  } catch (err) {
    logDaemonError("machine-relay", err)
    return null
  }
}

export async function runDaemonSubcommand(argv: readonly string[]): Promise<void> {
  const [command = "status", ...flags] = argv
  const socketPath = defaultDaemonSocketPath()
  const pidPath = defaultDaemonPidPath()

  if (command === "--help" || command === "-h" || command === "help") {
    printDaemonUsage(process.stdout)
    return
  }

  if (!SUBCOMMAND_VERBS.daemon.includes(command)) {
    process.stderr.write(`${CLI_NAME} daemon: unknown command "${command}"\n\n`)
    printDaemonUsage(process.stderr)
    process.exit(2)
  }

  if (command !== "autostart" && hasHelpFlag(flags)) {
    printDaemonUsage(process.stdout)
    return
  }

  if (command === "relay") return runDaemonRelay(flags)

  if (command === "autostart") {
    const { autostartCommand } = await import("./daemon-autostart.ts")
    return autostartCommand(flags)
  }

  const badFlag = flags.find(
    (flag) =>
      !(command === "start" && argvHasFlag([flag], "--resident")) && !(command === "status" && flag === "--json"),
  )
  const resident = switchFlag(flags, "--resident")
  if (badFlag !== undefined || resident === undefined) {
    process.stderr.write(`${CLI_NAME} daemon ${command}: bad option "${badFlag ?? flags.join(" ")}"\n\n`)
    printDaemonUsage(process.stderr)
    process.exit(2)
  }

  if (command === "status") return runDaemonStatus(flags, socketPath, pidPath)
  if (command === "stop") return runDaemonStop(socketPath)
  if (command === "restart") {
    await restartDaemon()
    console.log(`${CLI_NAME} daemon: restarted, listening on ${socketPath}`)
    return
  }

  await runDaemonStart(socketPath, pidPath, resident)
}
