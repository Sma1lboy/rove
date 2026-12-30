import { relaunchSelf } from "@sma1lboy/rove-api/cli/self-relaunch.ts"
import { SUBCOMMAND_VERBS } from "@sma1lboy/rove-api/cli/subcommands.ts"
import { alignBots } from "@sma1lboy/rove-core/bots/home/running-engine.ts"
import { refreshBots } from "@sma1lboy/rove-core/bots/session.ts"
import type { ChatConnector } from "@sma1lboy/rove-core/connectors/chat-connector.ts"
import { keepSharedRoveCliShim } from "@sma1lboy/rove-core/engine/core/rove-cli-shim.ts"
import { cancelAllLogins } from "@sma1lboy/rove-core/github/login.ts"
import { roveCliInvocation } from "@sma1lboy/rove-core/lib/node/process/invocation.ts"
import { refreshOutdatedSkills } from "@sma1lboy/rove-core/lib/node/skill-install.ts"
import { argvHasFlag, hasHelpFlag, switchFlag } from "@sma1lboy/rove-core/lib/pure/argv.ts"
import { RELAY_PREAMBLE } from "@sma1lboy/rove-core/machines/relay-preamble.ts"
import { renewWindowsLinks } from "@sma1lboy/rove-core/machines/windows/renew.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { migrateRoveDaemonStateLayout } from "@sma1lboy/rove-core/state/layout-migration.ts"
import { CURRENT_VERSION } from "@sma1lboy/rove-core/version.ts"
import {
  daemonSpawnReason,
  newestStart,
  unavailableDaemonMessage,
} from "@sma1lboy/rove-daemon/client/daemon-process.ts"
import { restartDaemon } from "@sma1lboy/rove-daemon/client/daemon-restart.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { adoptLoginServices } from "@sma1lboy/rove-daemon/client/login-service.ts"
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
} from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import { dropParentAgentSession } from "@sma1lboy/rove-daemon/daemon/pty/pty-env.js"
import { mayLead } from "@sma1lboy/rove-daemon/daemon/runtime/daemon-core.ts"
import { foreignHomeMessage, foreignHomeOf, stopDaemonProcess } from "@sma1lboy/rove-daemon/daemon/runtime/lifecycle.ts"
import { readPidFile, startDaemonServer } from "@sma1lboy/rove-daemon/daemon/runtime/server.ts"
import { startChatConnectors } from "../../connectors/registry.ts"
import { daemonRuntime } from "../../core/daemon-runtime.ts"
import { type RoveCore, createRoveCore } from "../../core/index.ts"
import { sweepIndexLeftovers } from "../../orchestrator/index/sweep.ts"
import { resolveModBinPath } from "../mod/mod-bin-path.ts"
import { keepBotsCurrent } from "./bot-renewal.ts"

const CLI_NAME = ROVE_PRODUCT_NAME

export function daemonUsage(): string {
  return [
    `Usage: ${CLI_NAME} daemon <command>`,
    "",
    "Commands:",
    "  status     Print the running daemon's status JSON (default)",
    "  start      Run the daemon in the foreground (this process becomes it)",
    "             --resident: never idle-stop when the last TUI leaves (headless host)",
    "  stop       Stop the running daemon and wait until it has exited",
    "  restart    Stop the daemon (graceful → SIGTERM → SIGKILL) and respawn it.",
    "             A daemon newer than this Rove comes back as its own version;",
    "             --force: restart on this Rove even when it is older",
    "  autostart  Start the daemon, resident, when you log in: autostart [on|off]",
    "",
  ].join("\n")
}

function printDaemonUsage(out: Pick<typeof process.stderr, "write">): void {
  out.write(daemonUsage())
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
    const issue = await unavailableDaemonMessage(socketPath, pidPath)
    if (issue) {
      console.log(
        asJson ? JSON.stringify({ running: false, socketPath, unresponsive: true, error: issue }, null, 2) : issue,
      )
    } else if (asJson) {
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

async function runDaemonStop(socketPath: string, pidPath: string): Promise<void> {
  const client = new RoveDaemonClient(socketPath)
  const foreign = await foreignHomeOf(client).finally(() => client.close())
  if (foreign !== null) {
    console.error(`${CLI_NAME} daemon: ${foreignHomeMessage(foreign, socketPath)}`)
    process.exitCode = 1
    return
  }
  const { pid, method } = await stopDaemonProcess(socketPath, pidPath)
  if (method === "refused" || method === "survived") {
    const why = method === "refused" ? "refused to stop" : `is still running (pid ${pid}) after SIGKILL`
    console.error(`${CLI_NAME} daemon: the daemon at ${socketPath} ${why}`)
    process.exitCode = 1
  } else if (method === "absent") {
    console.log(`${CLI_NAME} daemon: no daemon running at ${socketPath}`)
  } else {
    const forced = method === "sigkill" ? ` (pid ${pid} did not stop in time and was killed)` : ""
    console.log(`${CLI_NAME} daemon: stopped${forced}`)
  }
}

async function handToNewerCore(flags: readonly string[]): Promise<void> {
  if (daemonSpawnReason() !== "manual") return
  const own = roveCliInvocation({ sameInstall: true })
  const start = newestStart((args) => [...own, ...args])
  if (start.slice(0, own.length).join("\0") === own.join("\0")) return
  const [execPath = "", ...args] = start
  await relaunchSelf({
    renderer: null,
    proc: { execPath, execArgv: [], argv: [execPath, ...args, ...flags] },
    env: { ...process.env, ROVE_DAEMON_SPAWN_REASON: "handed-over" },
  })
}

function adoptOwnServices(): void {
  const invocation = roveCliInvocation({ sameInstall: true })
  if (!mayLead(invocation)) return
  try {
    for (const service of adoptLoginServices({ version: CURRENT_VERSION, invocation }))
      logDaemonInfo("login-service", `${service} starts v${CURRENT_VERSION} from now on`)
  } catch (err) {
    logDaemonError("login-service", err)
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
  let stopRenewal = () => {}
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
        stopRenewal()
        for (const connector of connectors) connector.stop()
        await core?.close()
      },
    },
  )
  void server.closed.then(() => process.exit(0))
  process.once("SIGINT", () => void server.close())
  process.once("SIGTERM", () => void server.close())
  server.publish("connectors", { health: {} })
  console.log(`${CLI_NAME} daemon: listening on ${server.socketPath}`)
  adoptOwnServices()
  relayHost = await startRelayHost(server.socketPath, () => server.reevaluateIdle())
  try {
    for (const { target, error } of refreshOutdatedSkills()) {
      if (error) logDaemonError("skill-refresh", new Error(`${target.dir}: ${error}`))
      else logDaemonInfo("skill-refresh", `refreshed ${target.dir}`)
    }
  } catch (err) {
    logDaemonError("skill-refresh", err)
  }
  try {
    renewWindowsLinks()
  } catch (err) {
    logDaemonError("windows-links", err)
  }
  const bots = new RoveDaemonClient(server.socketPath)
  await refreshBots(bots)
    .then(() => alignBots(bots))
    .catch((err) => logDaemonError("bot-refresh", err))
    .finally(() => bots.close())
  stopRenewal = keepBotsCurrent(server.socketPath)
  connectors = await startChatConnectors(
    { socketPath: server.socketPath, log: logDaemonInfo, keepAliveChanged: () => server.reevaluateIdle() },
    (health) => server.publish("connectors", { health }),
  )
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
      !(command === "start" && argvHasFlag([flag], "--resident")) &&
      !(command === "status" && flag === "--json") &&
      !(command === "restart" && argvHasFlag([flag], "--force")),
  )
  const resident = switchFlag(flags, "--resident")
  const force = switchFlag(flags, "--force")
  if (badFlag !== undefined || resident === undefined || force === undefined) {
    process.stderr.write(`${CLI_NAME} daemon ${command}: bad option "${badFlag ?? flags.join(" ")}"\n\n`)
    printDaemonUsage(process.stderr)
    process.exit(2)
  }

  if (command === "status") return runDaemonStatus(flags, socketPath, pidPath)
  if (command === "stop") return runDaemonStop(socketPath, pidPath)
  if (command === "restart") {
    const { version, keptOver } = await restartDaemon({ force })
    console.log(`${CLI_NAME} daemon: restarted, listening on ${socketPath}`)
    if (keptOver) {
      console.log(
        `${CLI_NAME} daemon: it runs ${version}, which is newer than this ${CLI_NAME} (${keptOver}). To go down to ${keptOver}: ${CLI_NAME} daemon restart --force`,
      )
    }
    return
  }

  await handToNewerCore(flags)
  await runDaemonStart(socketPath, pidPath, resident)
}
