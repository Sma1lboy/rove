import { homedir } from "node:os"
import { basename } from "node:path"
import { engineSpec } from "@sma1lboy/rove-core/engine/core/engine-spec.ts"
import { resetAvailableVendorsCache } from "@sma1lboy/rove-core/engine/routing/account-detect.ts"
import { engineLogin } from "@sma1lboy/rove-core/engine/routing/engine-health.ts"
import {
  detectEngineStatus,
  detectEngineStatuses,
  probeableEngineIds,
  summarizeEngines,
} from "@sma1lboy/rove-core/engine/routing/engine-status.ts"
import { engineDisplayName } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import { t } from "@sma1lboy/rove-core/i18n/index.ts"
import { appleGitMissing, gitReady } from "@sma1lboy/rove-core/lib/node/process/apple-git.ts"
import {
  type GitInstall,
  WINDOWS_NODE_COMMAND,
  gitInstall,
  installsWithoutPassword,
} from "@sma1lboy/rove-core/lib/node/process/git-install.ts"
import { probe } from "@sma1lboy/rove-core/lib/node/process/probe.ts"
import { installWindowsTool } from "@sma1lboy/rove-core/lib/node/process/windows-tools.ts"
import { resolvePreferredVendor } from "@sma1lboy/rove-core/state/prefs/vendor-prefs.ts"
import { getSavedRepos, resolveMainRepoRoot } from "@sma1lboy/rove-core/state/repos/repos.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { DEFAULT_BASE_REF, getCurrentBranch, validateRepoPath } from "@sma1lboy/rove-core/worktree/git-snapshot.ts"
import { resolveNodeBinary } from "@sma1lboy/rove-daemon/client/pty-process.ts"
import { BridgeError } from "../../transport/protocol.ts"
import { flag, oneOf, text } from "../args.ts"
import { createInstallJobs, runInstaller } from "../settings/install-job.ts"
import type { OpContext, OpTable } from "../types.ts"

const APPLE_TOOLS_APP = "/System/Library/CoreServices/Install Command Line Developer Tools.app"
const APPLE_TOOLS_MS = 10_000
const APPLE_WINDOW_MS = 2_000

interface EngineChip {
  readonly id: string
  readonly name: string
}

interface QuickStart {
  readonly repo: string
  readonly label: string
  readonly baseRef: string
  readonly engine: string
}

export interface Missing extends GitInstall {
  readonly id: "git" | "node"
  readonly needs: "agents" | "worktrees"
  readonly how: "install" | "terminal" | "window" | "self"
  readonly running?: true
}

const shellWord = (text: string): string => (/^[\w./-]+$/.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`)

const signInLine = (id: VendorId, program: string): string =>
  [shellWord(program), ...(engineSpec(id).loginCommand?.split(" ").slice(1) ?? [])].join(" ")

const chip = (id: VendorId): EngineChip => ({ id, name: engineDisplayName(id) })

export const welcomeDeps = {
  cwd: (): string | null => {
    try {
      return process.cwd()
    } catch {
      return null
    }
  },
  gitReady: (): boolean => gitReady(),
  signedIn: async (id: VendorId): Promise<boolean> => engineLogin(await detectEngineStatus(id)) === "yes",
  appleGitMissing: (): boolean => appleGitMissing(),
  platform: process.platform as NodeJS.Platform,
  gitInstall: (): GitInstall => gitInstall(),
  installsAlone: (): Promise<boolean> => installsWithoutPassword(),
  runInstaller,
  installWindowsTool,
  nodeReady: (): boolean => resolveNodeBinary() !== null,
  sleep: (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms)),
  run: (command: string, args: readonly string[]): Promise<number | null> =>
    probe(command, args, APPLE_TOOLS_MS).then(({ code }) => code),
  async engines(): Promise<{
    usable: readonly VendorId[]
    signedOut: readonly VendorId[]
    programs?: Readonly<Record<string, string>>
    loginUnknown?: readonly VendorId[]
  }> {
    resetAvailableVendorsCache()
    return probeableEngineIds()
      .then(detectEngineStatuses)
      .then((statuses) => ({
        ...summarizeEngines(statuses),
        programs: Object.fromEntries(statuses.flatMap((s) => (s.binary.found ? [[s.vendor, s.binary.path]] : []))),
        loginUnknown: statuses.flatMap((s) => (s.binary.found && engineLogin(s) === "unknown" ? [s.vendor] : [])),
      }))
      .catch(() => ({ usable: [], signedOut: [] }))
  },
  savedRepos: (): readonly string[] => [...getSavedRepos()].sort(),
  repoOf(dir: string): string | null {
    try {
      return validateRepoPath(dir) === null ? resolveMainRepoRoot(dir) : null
    } catch {
      return null
    }
  },
  branchOf: (dir: string): string | null => getCurrentBranch(dir),
  preferredEngine: (): VendorId => resolvePreferredVendor(),
}

const installs = createInstallJobs()

async function howToInstall({ command, system }: GitInstall): Promise<Missing["how"]> {
  if (welcomeDeps.platform === "darwin") return "window"
  if (welcomeDeps.platform === "win32") return "install"
  if (welcomeDeps.platform !== "linux" || !command || system) return "self"
  return (await welcomeDeps.installsAlone()) ? "install" : "terminal"
}

async function missingHere(git: boolean): Promise<Missing[]> {
  const windows = welcomeDeps.platform === "win32"
  const missing: Missing[] = []
  if (!git) {
    const way = welcomeDeps.gitInstall()
    missing.push({
      id: "git",
      needs: windows ? "agents" : "worktrees",
      how: await howToInstall(way),
      ...way,
      ...(installs.running("git") ? { running: true } : {}),
    })
  }
  if (windows && !welcomeDeps.nodeReady())
    missing.push({
      id: "node",
      needs: "agents",
      how: "install",
      command: WINDOWS_NODE_COMMAND,
      ...(installs.running("node") ? { running: true } : {}),
    })
  return missing
}

async function installInTerminal(command: string, { api }: OpContext): Promise<{ installed: false; taskId: string }> {
  const { taskId } = await api.rpc<{ taskId: string }>("task.openDir", {
    dir: homedir(),
    noProject: true,
    shell: true,
    vendor: welcomeDeps.preferredEngine(),
    title: t("doctor.fix.gitInstallTitle"),
  })
  await api.verb("tab-new", [flag("task-id", taskId), flag("kind", "shell"), "--own", flag("type", command)])
  return { installed: false, taskId }
}

async function askApple(): Promise<void> {
  await welcomeDeps.run("/usr/bin/xcode-select", ["--install"])
  await welcomeDeps.sleep(APPLE_WINDOW_MS)
  await welcomeDeps.run("/usr/bin/open", [APPLE_TOOLS_APP])
}

export const welcomeOps: OpTable = {
  "welcome.env": {
    kind: "read",
    destructive: false,
    wraps: "helpers probeableEngineIds + detectEngineStatuses, firstTaskRepo",
    async run() {
      const [{ usable, signedOut, programs, loginUnknown }, git] = await Promise.all([
        welcomeDeps.engines(),
        welcomeDeps.gitReady(),
      ])
      const dir = welcomeDeps.cwd()
      const repo = dir === null ? null : welcomeDeps.repoOf(dir)
      let start: QuickStart | null = null
      if (repo !== null && git && usable.length > 0) {
        const pref = welcomeDeps.preferredEngine()
        start = {
          repo,
          label: basename(repo),
          baseRef: welcomeDeps.branchOf(dir ?? repo) ?? welcomeDeps.branchOf(repo) ?? DEFAULT_BASE_REF,
          engine: usable.includes(pref) ? pref : (usable[0] ?? pref),
        }
      }
      return {
        engines: usable.map((id) =>
          loginUnknown?.includes(id) ? { ...chip(id), login: "unknown" as const } : chip(id),
        ),
        signedOut: signedOut.map((id) => ({ ...chip(id), signIn: signInLine(id, programs?.[id] ?? id) })),
        git,
        missing: await missingHere(git),
        ...(git ? {} : { appleGit: welcomeDeps.appleGitMissing() }),
        start,
        project: repo ?? welcomeDeps.savedRepos()[0] ?? null,
      }
    },
  },
  "welcome.missing": {
    kind: "read",
    destructive: false,
    wraps:
      "gitReady, gitInstall and, on Windows, resolveNodeBinary: the `missing` of welcome.env without its engine probes",
    run: async () => ({ missing: await missingHere(welcomeDeps.gitReady()) }),
  },
  "welcome.install": {
    kind: "write",
    destructive: false,
    wraps:
      "on Windows installWindowsTool (a pinned download, checked, for this user only); elsewhere the command gitInstall built: run by Rove where no password is needed, else in a new terminal tab where the person types it; the client names only the program",
    async run(args, ctx) {
      const id = oneOf(args, "id", ["git", "node"])
      if (installs.running(id)) return installs.join(id, async () => null, ctx.progress)
      const item = (await missingHere(welcomeDeps.gitReady())).find((one) => one.id === id)
      if (!item) return { installed: true }
      const { how, command } = item
      if (how === "window") {
        await askApple()
        return { installed: false }
      }
      if (how === "self" || !command)
        throw new BridgeError("NOT_POSSIBLE", `Rove cannot install ${id} on this computer by itself`, { command })
      if (how === "terminal") return installInTerminal(command, ctx)
      const plan = async () => ({
        name: id,
        command,
        run: (onLine: (line: string) => void) =>
          welcomeDeps.platform === "win32"
            ? welcomeDeps.installWindowsTool(id, onLine)
            : welcomeDeps.runInstaller(command, onLine),
        found: () => (id === "git" ? welcomeDeps.gitReady() : welcomeDeps.nodeReady()),
      })
      return installs.join(id, plan, ctx.progress)
    },
  },
  "welcome.signedIn": {
    kind: "write",
    destructive: false,
    wraps: "detectEngineStatus of one engine; once signed in, the engine's afterSignIn (Claude skips its theme screen)",
    async run(args) {
      const id = text(args, "engine", 64)
      if (!(await welcomeDeps.signedIn(id))) return { signedIn: false }
      engineSpec(id).afterSignIn?.()
      return { signedIn: true }
    },
  },
  "welcome.installAppleTools": {
    kind: "write",
    destructive: false,
    wraps: "xcode-select --install, then Apple's own window brought to the front",
    async run() {
      if (!welcomeDeps.appleGitMissing()) return { asked: false }
      await askApple()
      return { asked: true }
    },
  },
}
