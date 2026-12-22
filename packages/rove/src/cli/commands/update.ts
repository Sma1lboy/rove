import { spawnSync } from "node:child_process"
import { updaterShell, updaterShellFailureHint } from "@sma1lboy/rove-core/lib/node/process/updater-shell.ts"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { DEFAULT_RELEASE_CHANNEL, RELEASE_CHANNELS, type ReleaseChannel } from "@sma1lboy/rove-core/release-channels.ts"
import { preferredReleaseChannel, rememberReleaseChannel } from "@sma1lboy/rove-core/state/prefs/update-channel.ts"
import {
  BREAKING_VERSIONS,
  CURRENT_VERSION,
  UPDATE_COMMAND,
  UPDATE_SCRIPT_URL,
  breakingVersionsCrossed,
  channelOf,
  checkLatestVersion,
  fetchReleaseSummaries,
  recommendedGlobalInstallCommand,
  updateCommandFor,
} from "@sma1lboy/rove-core/version.ts"

const CLI_NAME = ROVE_PRODUCT_NAME

export type UpdatePlan = {
  command: string
  args: string[]
  display: string
}

type RunDeps = {
  spawn: typeof spawnSync
  stdout: Pick<typeof process.stdout, "write">
  stderr: Pick<typeof process.stderr, "write">
  exit: (code: number) => never
  channel: { get: () => ReleaseChannel; remember: (channel: ReleaseChannel) => void }
}

export function updatePlan(target?: string): UpdatePlan {
  const shell = updateCommandFor(target)
  return {
    command: updaterShell(),
    args: ["-c", shell],
    display: shell,
  }
}

type ParsedArgs = {
  help: boolean
  dryRun: boolean
  list: boolean
  version?: string
  channel?: ReleaseChannel
}

const VERSION_SHAPE = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/

function isReleaseChannel(value: string): value is ReleaseChannel {
  return (RELEASE_CHANNELS as readonly string[]).includes(value)
}

const CHANNEL_FLAGS: Readonly<Record<string, ReleaseChannel>> = {
  "--nightly": "nightly",
  "--next": "next",
  "--stable": "latest",
  "--latest": "latest",
  stable: "latest",
}

export function parseUpdateArgs(args: readonly string[]): ParsedArgs {
  let dryRun = false
  let list = false
  let version: string | undefined
  let channel: ReleaseChannel | undefined

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]
    if (arg === undefined) continue
    if (arg === "--help" || arg === "-h" || arg === "help") return { help: true, dryRun, list, version, channel }
    if (arg === "dry-run" || arg === "--dry-run") {
      dryRun = true
      continue
    }
    if (arg === "list" || arg === "--list") {
      list = true
      continue
    }
    if (arg === "--channel" || arg.startsWith("--channel=")) {
      const inline = arg.startsWith("--channel=") ? arg.slice("--channel=".length) : undefined
      const value = inline ?? args[++i]
      if (value === undefined || !isReleaseChannel(value)) {
        process.stderr.write(
          `${CLI_NAME} update: --channel expects one of ${RELEASE_CHANNELS.join(", ")}${
            value === undefined ? "" : ` (got "${value}")`
          }\n\n`,
        )
        printUsage(process.stderr)
        process.exit(2)
      }
      channel = value
      continue
    }
    const flagged = CHANNEL_FLAGS[arg]
    if (channel === undefined && flagged !== undefined) {
      channel = flagged
      continue
    }
    if (channel === undefined && isReleaseChannel(arg)) {
      channel = arg
      continue
    }
    if (version === undefined && VERSION_SHAPE.test(arg)) {
      version = arg
      continue
    }
    process.stderr.write(`${CLI_NAME} update: unknown argument "${arg}"\n\n`)
    printUsage(process.stderr)
    process.exit(2)
  }

  if (version !== undefined && channel !== undefined) {
    process.stderr.write(
      `${CLI_NAME} update: pass either a version (${version}) or a channel (${channel}), not both\n\n`,
    )
    printUsage(process.stderr)
    process.exit(2)
  }

  return { help: false, dryRun, list, version, channel }
}

function printUsage(out: Pick<typeof process.stderr, "write">): void {
  out.write(
    [
      `Usage: ${CLI_NAME} update [version|channel|list|dry-run]`,
      "",
      "Runs Rove's GitHub-hosted update script. With [version] (e.g.",
      "0.7.90) the script installs that exact release instead of the",
      "head of your channel.",
      "",
      "Verbs (--flag spellings also accepted):",
      "  list      Browse recent versions — a TUI page with release notes",
      "            when interactive, plain text when piped",
      "  dry-run   Print the command without running it",
      "",
      "Flags:",
      "  --next             Install the newest build of main and stay on it",
      "  --nightly          Install the nightly preview and stay on it",
      "  --stable           Go back to stable releases and stay there",
      "  --channel <name>   The same, by channel name. The bare name works",
      "                     too: `update next`",
      "",
      "Channels:",
      "  latest    Stable releases (default; also spelled `stable`)",
      "  next      Every merge to main — newest, gated by the fast checks only",
      "  nightly   Automated daily cut from main, behind the full suite",
      "",
      `Running: ${channelOf()} build. Following: ${preferredReleaseChannel()}`,
      "",
      "A channel you pick is remembered (state.json `update.channel`, also in",
      "Settings → General), so a bare `update` and the update check follow it.",
      "",
      "Default command:",
      `  ${UPDATE_COMMAND}`,
      "",
      "Script URL:",
      `  ${UPDATE_SCRIPT_URL}`,
      "",
      "Manual fallback:",
      `  ${recommendedGlobalInstallCommand()}`,
      "",
      "Examples:",
      `  ${CLI_NAME} update`,
      `  ${CLI_NAME} update 0.7.90`,
      `  ${CLI_NAME} update --nightly`,
      `  ${CLI_NAME} update --stable`,
      `  ${CLI_NAME} update list`,
      `  ${CLI_NAME} update dry-run`,
      "",
    ].join("\n"),
  )
}

async function printVersionList(io: RunDeps): Promise<void> {
  const releases = await fetchReleaseSummaries(20)
  if (releases.length === 0) {
    io.stderr.write(
      `${CLI_NAME} update: could not fetch the release list (offline or rate-limited). Check your connection, then retry ${CLI_NAME} update list.\n`,
    )
    io.exit(1)
  }
  for (const release of releases) {
    const markers = [
      release.version === CURRENT_VERSION ? "(current)" : "",
      BREAKING_VERSIONS.includes(release.version) ? `(breaking — needs \`${CLI_NAME} reset\`)` : "",
    ]
      .filter(Boolean)
      .join(" ")
    io.stdout.write(`${release.version}${markers ? `  ${markers}` : ""}\n`)
  }
  io.stdout.write(`\ninstall one with: ${CLI_NAME} update <version>\n`)
}

async function warnBreakingCrossings(target: string | undefined, channel: ReleaseChannel, io: RunDeps): Promise<void> {
  if (BREAKING_VERSIONS.length === 0) return
  const resolved = target ?? (await checkLatestVersion({ force: true, channel }))?.latest
  if (!resolved) return
  const crossed = breakingVersionsCrossed(CURRENT_VERSION, resolved)
  if (crossed.length === 0) return
  io.stderr.write(
    [
      `warning: ${CURRENT_VERSION} -> ${resolved} crosses breaking version(s): ${crossed.join(", ")}.`,
      `After this update, Rove will refuse to start until you run \`${CLI_NAME} reset\``,
      "(worktrees are never touched; add --hard only to also wipe the task index).",
      "",
    ].join("\n"),
  )
}

const FOLLOW_UP_NOTE = [
  "",
  `${CLI_NAME}: installed. Two background processes are still running the old build:`,
  `  daemon    → \`${CLI_NAME} daemon restart\` (safe; never touches live sessions)`,
  `  pty host  → only \`${CLI_NAME} reset\` replaces it, and that ends every live`,
  "              terminal and engine session — do it when you can afford to.",
  `Run \`${CLI_NAME} doctor\` to see which of the two is actually stale.`,
  "",
].join("\n")

export async function runUpdateSubcommand(args: readonly string[], deps?: Partial<RunDeps>): Promise<void> {
  const io: RunDeps = {
    spawn: deps?.spawn ?? spawnSync,
    stdout: deps?.stdout ?? process.stdout,
    stderr: deps?.stderr ?? process.stderr,
    exit: deps?.exit ?? ((code) => process.exit(code)),
    channel: deps?.channel ?? { get: () => preferredReleaseChannel(), remember: rememberReleaseChannel },
  }
  const parsed = parseUpdateArgs(args)
  if (parsed.help) {
    printUsage(io.stdout)
    return
  }
  if (parsed.list) {
    if (deps === undefined && process.stdout.isTTY) {
      const { startVersionsHost } = await import("../../tui-react/component/versions-page.tsx")
      await startVersionsHost()
      return
    }
    await printVersionList(io)
    return
  }

  const channel = parsed.channel ?? io.channel.get()
  const target = parsed.version ?? (channel === DEFAULT_RELEASE_CHANNEL ? undefined : channel)
  const plan = updatePlan(target)
  const switching = parsed.version === undefined && channel !== channelOf()
  io.stdout.write(`${CLI_NAME} ${CURRENT_VERSION} -> ${target ?? channel}\n`)
  if (switching) io.stdout.write(`switching channel: ${channelOf()} -> ${channel}\n`)
  io.stdout.write(`running: ${plan.display}\n`)
  await warnBreakingCrossings(parsed.version, channel, io)
  if (parsed.dryRun) return

  const result = io.spawn(plan.command, plan.args, { stdio: "inherit" })
  if (result.error) {
    io.stderr.write(`${CLI_NAME} update: failed to run ${plan.command}: ${result.error.message}\n`)
    const hint = updaterShellFailureHint()
    if (hint) io.stderr.write(hint)
    io.exit(1)
  }
  if (result.status === 0) {
    if (parsed.channel !== undefined && parsed.version === undefined) io.channel.remember(parsed.channel)
    io.stdout.write(FOLLOW_UP_NOTE)
  }
  io.exit(result.status ?? 1)
}
