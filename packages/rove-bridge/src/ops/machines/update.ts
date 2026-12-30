import { spawn } from "node:child_process"
import { relaunchSelf } from "@sma1lboy/rove-api/cli/self-relaunch.ts"
import { CATALOGS, type LocaleId } from "@sma1lboy/rove-core/i18n/catalog.ts"
import { interpolate, lookup } from "@sma1lboy/rove-core/i18n/lookup.ts"
import { updatePlan, updaterShellFailureHint } from "@sma1lboy/rove-core/lib/node/process/updater-shell.ts"
import { errorMessage } from "@sma1lboy/rove-core/lib/pure/error-message.ts"
import { restartDaemon } from "@sma1lboy/rove-daemon/client/daemon-restart.ts"
import { coreToFollow, followedBy } from "@sma1lboy/rove-daemon/client/follow.ts"

import type { ReleaseChannel } from "@sma1lboy/rove-core/release-channels.ts"
import { normalizeReleaseChannel, preferredReleaseChannel } from "@sma1lboy/rove-core/state/prefs/update-channel.ts"
import { loadStateFile } from "@sma1lboy/rove-core/state/store.ts"
import {
  CURRENT_VERSION,
  type NotesLocale,
  type ReleaseNotesRangeItem,
  type UpdateInfo,
  checkLatestVersion,
  fetchReleaseNotes,
  fetchReleaseNotesRange,
} from "@sma1lboy/rove-core/version.ts"
import { bridgeArgs } from "../../transport/follow.ts"
import { BridgeError, optBool } from "../../transport/protocol.ts"
import { stdinLeaseEnv } from "../../transport/stdin-lease.ts"
import { optOneOf, text } from "../args.ts"
import { PREF_DEFS } from "../settings/prefs-defs.ts"
import type { OpTable } from "../types.ts"

const VERSION = /^\d+\.\d+\.\d+(-next\.\d+)?$/
const LOCALES = ["en", "zh"] as const

export function restartFailed(err: unknown): never {
  throw new BridgeError("RESTART_FAILED", errorMessage(err))
}

interface UpdateDeps {
  readonly current: string
  readonly check: (force: boolean, channel: ReleaseChannel | null) => Promise<UpdateInfo | null>
  readonly notesRange: (
    current: string,
    latest: string,
    locale: NotesLocale,
  ) => Promise<readonly ReleaseNotesRangeItem[]>
  readonly notes: (version: string, locale: NotesLocale) => Promise<ReleaseNotesRangeItem | null>
  readonly install: (onOutput: (chunk: string) => void, onExit: (code: number) => void) => { readonly display: string }
  readonly restart: () => Promise<void>
}

const OUTPUT_CAP = 16_000

function installLatest(onOutput: (chunk: string) => void, onExit: (code: number) => void): { display: string } {
  const plan = updatePlan(preferredReleaseChannel(loadStateFile()))
  const child = spawn(plan.command, plan.args, { stdio: ["ignore", "pipe", "pipe"] })
  child.stdout.on("data", (b: Buffer) => onOutput(b.toString()))
  child.stderr.on("data", (b: Buffer) => onOutput(b.toString()))
  child.on("error", (err) => {
    onOutput(`failed to run ${plan.command}: ${err.message}\n${updaterShellFailureHint() ?? ""}`)
    onExit(1)
  })
  child.on("close", (code) => onExit(code ?? 1))
  return { display: plan.display }
}

const RELAUNCH_AFTER_REPLY_MS = 100

async function restartOntoInstalled(): Promise<void> {
  const newer = await coreToFollow()
  if (!newer) {
    const { version, keptOver } = await restartDaemon()
    if (keptOver) {
      const locale = PREF_DEFS.locale.read(loadStateFile()) as LocaleId
      const template = lookup(CATALOGS[locale], "update.refresh.daemonNewer")
      throw new Error(interpolate(template ?? "", { daemon: version, version: keptOver }))
    }
  }
  const own = { execPath: process.execPath, execArgv: process.execArgv, argv: bridgeArgs() }
  const next = newer ? followedBy(newer, bridgeArgs().slice(2)) : { proc: own, env: process.env }
  setTimeout(
    () => relaunchSelf({ renderer: null, proc: next.proc, env: { ...next.env, ...stdinLeaseEnv() } }),
    RELAUNCH_AFTER_REPLY_MS,
  )
}

const realDeps: UpdateDeps = {
  current: CURRENT_VERSION,
  check: (force, channel) =>
    checkLatestVersion({ force, channel: channel ?? preferredReleaseChannel(loadStateFile()) }),
  notesRange: (current, latest, locale) => fetchReleaseNotesRange({ current, latest, locale }),
  notes: fetchReleaseNotes,
  install: installLatest,
  restart: restartOntoInstalled,
}

interface UpdateRun {
  command: string
  output: string
  code: number | null
}

let installing = 0
export const updating = (): boolean => installing > 0

export function createUpdateOps(deps: UpdateDeps = realDeps): OpTable {
  let run: UpdateRun | null = null
  const status = () =>
    run ? { running: run.code === null, command: run.command, code: run.code, output: run.output } : null
  return {
    "update.check": {
      kind: "read",
      destructive: false,
      wraps: "checkLatestVersion + fetchReleaseNotesRange (npm registry, GitHub releases)",
      async run(args) {
        const info = await deps.check(optBool(args, "force") === true, normalizeReleaseChannel(args.channel))
        const locale = optOneOf(args, "locale", LOCALES) ?? "en"
        const notes = info?.hasUpdate ? await deps.notesRange(info.current, info.latest, locale) : []
        return { current: deps.current, info, notes }
      },
    },
    "release.notes": {
      kind: "read",
      destructive: false,
      wraps: "fetchReleaseNotes (GitHub release notes for vX.Y.Z or vX.Y.Z-next.N, in `locale` when translated)",
      async run(args) {
        const version = text(args, "version", 32)
        if (!VERSION.test(version)) throw new BridgeError("BAD_ARGS", "version must be x.y.z or x.y.z-next.n")
        return { notes: await deps.notes(version, optOneOf(args, "locale", LOCALES) ?? "en") }
      },
    },
    "update.run": {
      kind: "write",
      destructive: true,
      wraps:
        "rove update (the stored channel's installer; the daemon and this bridge keep the old build until restarted)",
      async run() {
        if (run?.code === null) throw new BridgeError("BUSY", "an update is already running")
        const started: UpdateRun = { command: "", output: "", code: null }
        run = started
        installing++
        started.command = deps.install(
          (chunk) => {
            started.output = (started.output + chunk).slice(-OUTPUT_CAP)
          },
          (code) => {
            if (started.code !== null) return
            started.code = code
            installing--
          },
        ).display
        return { status: status() }
      },
    },
    "update.restart": {
      kind: "write",
      destructive: true,
      wraps:
        "rove daemon restart, then this bridge re-run with its own arguments (open pages reconnect and reload; engine sessions live in the PTY host and keep running)",
      async run() {
        if (run?.code === null) throw new BridgeError("BUSY", "an update is still running")
        await deps.restart().catch(restartFailed)
        return {}
      },
    },
    "update.status": {
      kind: "read",
      destructive: false,
      wraps: "the last update.run of this bridge: running, exit code, output tail",
      async run() {
        return { status: status() }
      },
    },
  }
}

export const updateOps: OpTable = createUpdateOps()
