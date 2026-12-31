import { basename } from "node:path"
import { resetAvailableVendorsCache } from "@sma1lboy/rove-core/engine/routing/account-detect.ts"
import { engineLogin } from "@sma1lboy/rove-core/engine/routing/engine-health.ts"
import {
  detectEngineStatuses,
  probeableEngineIds,
  summarizeEngines,
} from "@sma1lboy/rove-core/engine/routing/engine-status.ts"
import { engineDisplayName } from "@sma1lboy/rove-core/engine/session/interactive-command.ts"
import { appleGitMissing, gitReady } from "@sma1lboy/rove-core/lib/node/process/apple-git.ts"
import { probe } from "@sma1lboy/rove-core/lib/node/process/probe.ts"
import { resolvePreferredVendor } from "@sma1lboy/rove-core/state/prefs/vendor-prefs.ts"
import { getSavedRepos, resolveMainRepoRoot } from "@sma1lboy/rove-core/state/repos/repos.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"
import { DEFAULT_BASE_REF, getCurrentBranch, validateRepoPath } from "@sma1lboy/rove-core/worktree/git-snapshot.ts"
import type { OpTable } from "../types.ts"

const APPLE_TOOLS_APP = "/System/Library/CoreServices/Install Command Line Developer Tools.app"
const APPLE_TOOLS_MS = 10_000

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

const shellWord = (text: string): string => (/^[\w./-]+$/.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`)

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
  appleGitMissing: (): boolean => appleGitMissing(),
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
        signedOut: signedOut.map((id) => ({ ...chip(id), signIn: shellWord(programs?.[id] ?? id) })),
        git,
        ...(git ? {} : { appleGit: welcomeDeps.appleGitMissing() }),
        start,
        project: repo ?? welcomeDeps.savedRepos()[0] ?? null,
      }
    },
  },
  "welcome.installAppleTools": {
    kind: "write",
    destructive: false,
    wraps: "xcode-select --install, then Apple's own window brought to the front",
    async run() {
      if (!welcomeDeps.appleGitMissing()) return { asked: false }
      await welcomeDeps.run("/usr/bin/xcode-select", ["--install"])
      await welcomeDeps.run("/usr/bin/open", [APPLE_TOOLS_APP])
      return { asked: true }
    },
  },
}
