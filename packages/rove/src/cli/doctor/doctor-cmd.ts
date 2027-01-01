import { preRenameStateDir } from "@sma1lboy/rove-daemon/daemon/infra/pre-rename-runtime.ts"

import { existsSync, statSync } from "node:fs"
import { join } from "node:path"
import { hookConfigIssues } from "@sma1lboy/rove-core/engine/hooks/hook-config-check.ts"
import { homeDir, kvStatePath, roveStateDir } from "@sma1lboy/rove-core/env.ts"
import { WINDOWS_NODE_COMMAND } from "@sma1lboy/rove-core/lib/node/process/git-install.ts"
import { skillOverview } from "@sma1lboy/rove-core/lib/node/skill-install.ts"
import { formatBytes } from "@sma1lboy/rove-core/lib/pure/display/format-bytes.ts"
import { readableLegacyIndexPath } from "@sma1lboy/rove-core/orchestrator/index/store-codec.ts"
import {
  isStaleInstallError,
  resolveRoveSpawn,
  unavailableDaemonMessage,
} from "@sma1lboy/rove-daemon/client/daemon-process.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { resolveNodeBinary } from "@sma1lboy/rove-daemon/client/pty-process.ts"
import { isForeignDaemonHome } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import {
  defaultDaemonLogPath,
  defaultDaemonPidPath,
  defaultDaemonSocketPath,
  defaultPtyHostLogPath,
  defaultPtyHostPidPath,
  defaultPtyHostSocketPath,
} from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import { runningDaemonPid } from "@sma1lboy/rove-daemon/daemon/runtime/lifecycle.ts"
import { readPidFile } from "@sma1lboy/rove-daemon/daemon/runtime/server.ts"
import { socketFileExists } from "@sma1lboy/rove-daemon/daemon/runtime/socket-guard.ts"

import { t } from "@sma1lboy/rove-core/i18n/index.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { CURRENT_VERSION, isNewerSemver } from "@sma1lboy/rove-core/version.ts"
import { MIN_BUN_VERSION, isBunAtLeast } from "../bun-runtime.ts"
import { tailNonEmptyLines, taskCount } from "../runtime/state-file-peek.ts"
import {
  type DoctorFix,
  applyFixes,
  daemonRestartFix,
  defaultFixRuntime,
  engineTabsManualFix,
  handoffManualFix,
  humanOnlyFix,
  killOrphansManualFix,
  noEngineFix,
  reinstallManualFix,
  resetManualFix,
  skillInstallFix,
  spawnHelperFix,
} from "./doctor-fix.ts"
import { classifyHookChannel, hookChannelDoctorLines } from "./doctor-hook-channel.ts"
import { installedSpawnHelpers, spawnHelperDoctorLines } from "./doctor-node-pty.ts"
import { type Orphan, collectOrphans, killOrphanGroups, orphanDoctorLines } from "./doctor-orphans.ts"
import { terminalDoctorLines } from "./doctor-terminal.ts"
import { probeEngines, probeGit } from "./env-checks.ts"
import { inspectLegacyTmux, legacyTmuxDoctorLines } from "./legacy-tmux.ts"

const CLI_NAME = ROVE_PRODUCT_NAME

type PtySessionStatus = { alive?: boolean; parked?: boolean; pid?: number | null }

type InspectSnapshot = {
  activity?: { tabs?: Record<string, Record<string, { source?: string }>> }
}

type PtyInventory = {
  pid?: number
  rssBytes?: number
  version?: string
  sessions?: PtySessionStatus[]
  stats?: {
    ringBytes?: number
    ringCapacityBytes?: number
    parkedSessions?: number
    parkedScreenBytes?: number
    parkRestoreDeltas?: number
    parkRestoreFallbacks?: number
  }
}

async function requestIfReachable<T>(
  socketPath: string,
  name: "daemon.status" | "pty.list" | "debug.inspect",
): Promise<T | null> {
  const client = new RoveDaemonClient(socketPath)
  try {
    return await client.request<T>(name, {})
  } catch {
    return null
  } finally {
    client.close()
  }
}

function fmtDuration(ms: number): string {
  const seconds = Math.floor(ms / 1000)
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`
}

function describeFile(path: string): string {
  try {
    const stat = statSync(path)
    return `present (${formatBytes(stat.size)}, modified ${stat.mtime.toISOString()})`
  } catch {
    return "absent"
  }
}

function describeInstall(): { line: string; ok: boolean } {
  try {
    const [, entry] = resolveRoveSpawn([])
    return { line: `install:  ✓ ${entry ?? process.execPath}`, ok: true }
  } catch (err) {
    if (!isStaleInstallError(err)) return { line: `install:  ? could not check (${String(err)})`, ok: true }
    return {
      line: [
        "install:  ✗ GONE — this process is running from an install that no longer exists on disk",
        "          it cannot start a daemon; every reconnect fails the same way until you reinstall",
        "          → npm install -g @sma1lboy/rove   (then relaunch Rove)",
      ].join("\n"),
      ok: false,
    }
  }
}

async function appendStoppedProcess(out: string[], label: string, pidPath: string, socketPath: string): Promise<void> {
  const pid = await readPidFile(pidPath)
  if (pid) out.push(`${label}: ✗ not running (stale pidfile → pid ${pid} could not be verified)`)
  else if (label === "pty host" && !socketFileExists(socketPath)) {
    out.push(`${label}: – ${t("doctor.notStarted.ptyHost")}`)
  } else out.push(`${label}: ✗ not running (no pidfile)`)
  if (socketFileExists(socketPath)) out.push(`          orphan socket file present: ${socketPath}`)
}

async function appendDaemonDoctor(
  out: string[],
  fixes: DoctorFix[],
  daemonSocket: string,
  daemonLog: string,
  neverStarted: boolean,
): Promise<void> {
  const daemon = await requestIfReachable<Record<string, unknown>>(daemonSocket, "daemon.status")
  if (daemon) {
    const pid = typeof daemon.daemonPid === "number" ? daemon.daemonPid : "?"
    const uptime = typeof daemon.uptimeMs === "number" ? fmtDuration(daemon.uptimeMs) : "?"
    const tasks = typeof daemon.taskCount === "number" ? daemon.taskCount : "?"
    const clients = typeof daemon.attachedClients === "number" ? daemon.attachedClients : "?"
    out.push(`daemon:  ✓ running (pid ${pid}, up ${uptime}, ${tasks} task(s), ${clients} client(s))`)
    const version = typeof daemon.roveVersion === "string" ? daemon.roveVersion : undefined
    if (version && isNewerSemver(version, CURRENT_VERSION)) {
      out.push(`         ⚠ older CLI: daemon is v${version}, you launched v${CURRENT_VERSION}`)
      out.push(`         → run \`${CLI_NAME} update\``)
    } else if (version && version !== CURRENT_VERSION) {
      out.push(`         ⚠ stale build: daemon is v${version}, you launched v${CURRENT_VERSION}`)
      out.push(`         → run \`${CLI_NAME} daemon restart\`, then relaunch Rove`)
      fixes.push(daemonRestartFix(CLI_NAME, "daemonStale"))
    } else if (version) out.push(`         build: v${version}`)
    if (isForeignDaemonHome(typeof daemon.homeDir === "string" ? daemon.homeDir : undefined, homeDir())) {
      out.push(`         ⚠ foreign home: daemon serves ${String(daemon.homeDir)}, you are reading ${homeDir()}`)
      out.push(`         → clear ROVE_HOME_DIR, then \`${CLI_NAME} daemon restart\``)
    }
    const snapshot = await requestIfReachable<InspectSnapshot>(daemonSocket, "debug.inspect")
    const tabs = snapshot?.activity?.tabs
    if (tabs) {
      const hookInput = { socketPath: daemonSocket, configIssues: hookConfigIssues() }
      const verdict = classifyHookChannel({ tabs, ...hookInput })
      out.push("", ...hookChannelDoctorLines(verdict, hookInput, CLI_NAME))
      if (verdict.kind === "down") fixes.push(daemonRestartFix(CLI_NAME, "hooksDown"), engineTabsManualFix())
    } else {
      out.push("", "hooks:   ? could not read the daemon's activity registry (debug.inspect unavailable)")
      fixes.push(daemonRestartFix(CLI_NAME, "inspectStale"))
    }
  } else {
    const pidPath = defaultDaemonPidPath()
    const issue = await unavailableDaemonMessage(daemonSocket, pidPath)
    if (issue) out.push(`daemon : ✗ WEDGED — ${issue}`)
    else if (neverStarted) out.push(`daemon : – ${t("doctor.notStarted.daemon")}`)
    else {
      await appendStoppedProcess(out, "daemon ", pidPath, daemonSocket)
      fixes.push(daemonRestartFix(CLI_NAME, "daemonDown"))
    }
    const tail = tailNonEmptyLines(daemonLog, 8)
    if (tail) {
      out.push("         last lines of daemon.log:")
      for (const line of tail.split("\n")) out.push(`         │ ${line}`)
    }
  }
  out.push("")
}

async function appendPtyHostDoctor(out: string[], fixes: DoctorFix[], ptySocket: string): Promise<PtyInventory | null> {
  const inventory = await requestIfReachable<PtyInventory>(ptySocket, "pty.list")
  if (inventory) {
    const sessions = inventory.sessions ?? []
    const parked = inventory.stats?.parkedSessions ?? sessions.filter((session) => session.parked).length
    out.push(
      `pty host: ✓ running (${sessions.length} session(s), ${sessions.filter((session) => session.alive).length} live, ${parked} parked)`,
    )
    if (typeof inventory.pid === "number" && typeof inventory.rssBytes === "number") {
      out.push(`         pid ${inventory.pid}, ${formatBytes(inventory.rssBytes)} RSS`)
    }
    const hostVersion = typeof inventory.version === "string" ? inventory.version : undefined
    if (hostVersion === undefined) {
      out.push("         build: unknown — this host predates the version check, so it is at least that old")
      out.push(`         → \`${CLI_NAME} reset\` replaces it (ends every live terminal and engine session)`)
    } else if (hostVersion !== CURRENT_VERSION) {
      out.push(`         ⚠ stale build: pty host is v${hostVersion}, you launched v${CURRENT_VERSION}`)
      out.push(`         → ${t("update.followUp.host", { cli: CLI_NAME })}`)
      out.push(`         ${t("update.followUp.hostRefused", { cli: CLI_NAME })}`)
      fixes.push(handoffManualFix(CLI_NAME))
    } else out.push(`         build: v${hostVersion}`)
    const stats = inventory.stats
    if (stats && typeof stats.ringBytes === "number" && typeof stats.ringCapacityBytes === "number") {
      out.push(`         ring: ${formatBytes(stats.ringBytes)} / ${formatBytes(stats.ringCapacityBytes)}`)
    }
    if (stats && typeof stats.parkedScreenBytes === "number") {
      out.push(`         parked screens: ${formatBytes(stats.parkedScreenBytes)}`)
    }
    if (stats && typeof stats.parkRestoreDeltas === "number" && typeof stats.parkRestoreFallbacks === "number") {
      out.push(
        `         park wakes: ${stats.parkRestoreDeltas} delta, ${stats.parkRestoreFallbacks} full replay fallback`,
      )
    }
  } else {
    const pidPath = defaultPtyHostPidPath()
    const alive = await runningDaemonPid(ptySocket, pidPath)
    if (alive !== null) {
      out.push(`pty host: ✗ WEDGED — process alive (pid ${alive}) but socket is unreachable`)
      fixes.push(resetManualFix(CLI_NAME, "resetPty"))
    } else {
      await appendStoppedProcess(out, "pty host", pidPath, ptySocket)
    }
  }
  if (process.platform === "win32") {
    const node = resolveNodeBinary()
    out.push(
      node
        ? `         node: ✓ ${node} (the Windows PTY host runs under it)`
        : "         node: ✗ not found on PATH — the Windows PTY host cannot start",
    )
    if (!node) fixes.push(humanOnlyFix("windowsNode", { command: WINDOWS_NODE_COMMAND }))
  }
  if (process.platform === "darwin") {
    const helpers = spawnHelperDoctorLines(installedSpawnHelpers())
    out.push(...helpers.lines)
    if (helpers.broken.length > 0) fixes.push(spawnHelperFix(helpers.broken))
  }
  out.push("")
  return inventory
}

function appendSkillDoctor(out: string[], fixes: DoctorFix[], neverStarted: boolean): void {
  const skill = skillOverview()
  const installCommand = `${CLI_NAME} skill install`
  if (skill.targets.length === 0) {
    out.push("skill:   – no coding agent with a known skills dir found")
  } else if (!skill.installed && neverStarted) {
    out.push(`skill:   – ${t("doctor.notStarted.skill")}`)
  } else if (!skill.installed) {
    out.push("skill:   ✗ Rove agent skill not installed", `         → ${installCommand}`)
    fixes.push(skillInstallFix(installCommand, false))
  } else if (skill.outdated.length > 0) {
    out.push(
      `skill:   ⚠ Rove agent skill out of date for ${skill.outdated.map((t) => t.displayName).join(", ")}`,
      `         → ${installCommand}`,
    )
    fixes.push(skillInstallFix(installCommand, true))
  } else out.push("skill:   ✓ Rove agent skill installed")
  out.push("")
}

async function collectDoctor(): Promise<{
  lines: string[]
  fixes: DoctorFix[]
  orphans: Orphan[]
  neverStarted: boolean
}> {
  const daemonSocket = defaultDaemonSocketPath()
  const daemonLog = defaultDaemonLogPath()
  const ptySocket = defaultPtyHostSocketPath()
  const ptyLog = defaultPtyHostLogPath()
  const canonicalTasks = join(roveStateDir(), "tasks.json")
  const legacyTasks = join(preRenameStateDir(homeDir()), "tasks.json")
  const readableLegacy = readableLegacyIndexPath(canonicalTasks, legacyTasks)
  const usingLegacyTasks = !existsSync(canonicalTasks) && readableLegacy !== undefined && existsSync(readableLegacy)
  const tasksPath = usingLegacyTasks ? legacyTasks : canonicalTasks
  const statePath = kvStatePath()
  const neverStarted = ![daemonSocket, defaultDaemonPidPath(), daemonLog, ptyLog, canonicalTasks, legacyTasks].some(
    existsSync,
  )
  const fixes: DoctorFix[] = []
  const git = await probeGit()
  if (!git.found) fixes.push(humanOnlyFix("git"))
  const engines = await probeEngines()
  if (!engines.anyUsable) fixes.push(noEngineFix(engines.signedOut))
  const install = describeInstall()
  if (!install.ok) fixes.push(reinstallManualFix())
  const staleBun = !isBunAtLeast(Bun.version)
  if (staleBun) fixes.push(humanOnlyFix("staleBun"))
  const out = [
    "Rove doctor",
    `  build:  v${CURRENT_VERSION} (${process.platform} ${process.arch}, bun ${Bun.version})`,
    ...(staleBun
      ? [`          ⚠ bun ${Bun.version} is below the ${MIN_BUN_VERSION} Rove needs — terminals will not paint`]
      : []),
    `  home:   ${homeDir()}`,
    "",
    ...(await terminalDoctorLines()),
    git.line,
    "",
    ...engines.lines,
    "",
    install.line,
    "",
  ]

  await appendDaemonDoctor(out, fixes, daemonSocket, daemonLog, neverStarted)
  const inventory = await appendPtyHostDoctor(out, fixes, ptySocket)

  const liveSessionPids = new Set<number>()
  for (const session of inventory?.sessions ?? []) {
    if (session.alive && typeof session.pid === "number") liveSessionPids.add(session.pid)
  }
  const orphaned = await collectOrphans(liveSessionPids)
  out.push(...orphanDoctorLines(orphaned.orphans, orphaned.error, CLI_NAME), "")
  if (orphaned.orphans.length > 0) fixes.push(killOrphansManualFix(CLI_NAME, orphaned.orphans.length))

  const legacy = await inspectLegacyTmux()
  out.push(...legacyTmuxDoctorLines(legacy), "")
  if (legacy.sessions.length > 0) fixes.push(resetManualFix(CLI_NAME, "resetLegacy"))

  appendSkillDoctor(out, fixes, neverStarted)

  const count = taskCount(tasksPath)
  out.push(
    `tasks.json: ${describeFile(tasksPath)}${count === null ? "" : ` — ${count} task(s)`}${
      usingLegacyTasks ? ` (legacy ${tasksPath}, not yet migrated)` : ""
    }`,
  )
  out.push(`state.json: ${describeFile(statePath)}`)
  out.push(`daemon.log: ${describeFile(daemonLog)}`)
  out.push(`pty.log: ${describeFile(ptyLog)}`)
  return { lines: out, fixes, orphans: orphaned.orphans, neverStarted }
}

async function sweepOrphans(orphans: readonly Orphan[]): Promise<string[]> {
  if (orphans.length === 0) return ["orphans: nothing to kill"]
  const { groups, survivors } = await killOrphanGroups(orphans)
  const lines = [`orphans: signalled ${groups.length} process group(s) covering ${orphans.length} process(es)`]
  if (survivors.length > 0) {
    lines.push(`         ✗ still alive after SIGKILL: group(s) ${survivors.join(", ")} — inspect with \`ps -g <pgid>\``)
  } else lines.push("         ✓ all of them are gone")
  return lines
}

export function doctorUsage(): string {
  return [
    `Usage: ${CLI_NAME} doctor [--report] [--fix] [--kill-orphans]`,
    "",
    "Read-only diagnosis of the daemon / Hosted PTY / engines / git / legacy tmux / state.",
    "",
    "Options:",
    "  --report        Also write a bug bundle (diagnosis + recent logs + env) to a file",
    "  --fix           Review the fixes one by one: safe ones run after a per-fix y/N,",
    "                  risky ones (kill sessions, install software) are printed only",
    "  --kill-orphans  End the process groups listed under `orphans:` (SIGTERM, then",
    "                  SIGKILL). Not undoable — run plain `doctor` and read the list first",
    "  -h, --help      Print this help",
    "",
  ].join("\n")
}

export async function runDoctorSubcommand(argv: readonly string[] = []): Promise<void> {
  if (argv.some((arg) => arg === "--help" || arg === "-h" || arg === "help")) {
    process.stdout.write(doctorUsage())
    return
  }
  const report = argv.some((arg) => arg === "--report")
  const fix = argv.some((arg) => arg === "--fix")
  const kill = argv.some((arg) => arg === "--kill-orphans")
  const known = new Set(["--report", "--fix", "--kill-orphans"])
  const unknown = argv.find((arg) => arg.length > 0 && !known.has(arg))
  if (unknown !== undefined) {
    process.stderr.write(
      `${CLI_NAME} doctor: unexpected argument "${unknown}"\n\nUsage: ${CLI_NAME} doctor [--report] [--fix] [--kill-orphans]\n`,
    )
    process.exit(2)
  }

  const { lines, fixes, orphans, neverStarted } = await collectDoctor()
  if (!fix && fixes.length > 0) {
    lines.push("", t("doctor.fix.hint", { count: fixes.length, command: `${CLI_NAME} doctor --fix` }))
  }
  if (neverStarted) lines.push("", t("doctor.notStarted.next", { command: CLI_NAME }))
  console.log(lines.join("\n"))
  if (kill) console.log(`\n${(await sweepOrphans(orphans)).join("\n")}`)
  if (fix) await applyFixes(fixes, defaultFixRuntime())
  if (report) {
    const { writeReportBundle } = await import("./doctor-report.ts")
    const path = writeReportBundle(lines)
    console.log(`\nreport written: ${path}`)
    console.log("attach this file to a bug report — it includes recent daemon + pty-host logs and env.")
  }
}
