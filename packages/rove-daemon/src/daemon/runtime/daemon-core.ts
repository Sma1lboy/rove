import { existsSync, readFileSync, rmSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { ROVE_STATE_DIR_BASENAME, readRoveEnv } from "../../compat-env.ts"
import { isNewerSemver } from "../../version.ts"
import { writeJsonAtomic, writeTextAtomicSync } from "../infra/json-file.ts"

export interface DaemonCore {
  readonly version: string
  readonly invocation: readonly string[]
}

export function daemonCorePath(homeDir: string): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "daemon.core")
}

export function writeDaemonCore(homeDir: string, { version, invocation }: DaemonCore): Promise<void> {
  clearFailedVersion(homeDir, version)
  return writeJsonAtomic(daemonCorePath(homeDir), { version, invocation }, { compact: true })
}

export function isSourceCore(invocation: readonly string[]): boolean {
  return readRoveEnv("DEV") === "1" || isSourceEntry(invocation)
}

const isSourceEntry = (invocation: readonly string[]): boolean => invocation.at(-1)?.endsWith(".ts") ?? false

export function readDaemonCore(homeDir: string): DaemonCore | null {
  return readCoreFile(daemonCorePath(homeDir))
}

export function heldCore(homeDir: string): DaemonCore | null {
  return readCoreFile(join(homeDir, ROVE_STATE_DIR_BASENAME, "hold"))
}

function readCoreFile(path: string): DaemonCore | null {
  try {
    const { version, invocation } = JSON.parse(readFileSync(path, "utf8"))
    const argv = Array.isArray(invocation) && invocation.every((arg) => typeof arg === "string")
    return typeof version === "string" && argv ? { version, invocation } : null
  } catch {
    return null
  }
}

export function versionOnDisk(invocation: readonly string[]): string | null {
  const [runtime] = invocation
  const entry = invocation.at(-1)
  if (invocation.length < 2 || !runtime || !entry || !existsSync(runtime) || !existsSync(entry)) return null
  try {
    const { version } = JSON.parse(readFileSync(join(dirname(entry), "../../package.json"), "utf8"))
    return typeof version === "string" ? version : null
  } catch {
    return null
  }
}

export function storeCore(home: string = homedir()): DaemonCore | null {
  const store = join(home, ROVE_STATE_DIR_BASENAME, "core")
  try {
    const version = readFileSync(join(store, "current"), "utf8").trim()
    const invocation = [
      join(store, version, process.platform === "win32" ? "bun.exe" : "bun"),
      join(store, version, "pkg/node_modules/@sma1lboy/rove/dist/cli/rove-run.js"),
    ]
    return version && versionOnDisk(invocation) === version ? { version, invocation } : null
  } catch {
    return null
  }
}

const failedPath = (homeDir: string) => join(homeDir, ROVE_STATE_DIR_BASENAME, "daemon.failed")

export function failedVersion(homeDir: string): string | null {
  try {
    return readFileSync(failedPath(homeDir), "utf8").trim() || null
  } catch {
    return null
  }
}

export function markFailedVersion(homeDir: string, version: string): void {
  writeTextAtomicSync(failedPath(homeDir), `${version}\n`)
}

export function clearFailedVersion(homeDir: string, started: string): void {
  if (failedVersion(homeDir) === started) rmSync(failedPath(homeDir), { force: true })
}

export function newestCore(
  own: DaemonCore | null,
  homeDir: string,
  { ownLast = false, store = storeCore() }: { readonly ownLast?: boolean; readonly store?: DaemonCore | null } = {},
): DaemonCore | null {
  if (own && isSourceCore(own.invocation)) return own
  const held = heldCore(homeDir)
  if (held && versionOnDisk(held.invocation) === held.version) return held
  const others = [readDaemonCore(homeDir), store].flatMap((core) => {
    const version = core && !isSourceEntry(core.invocation) ? versionOnDisk(core.invocation) : null
    return core && version ? [{ version, invocation: core.invocation }] : []
  })
  const failed = failedVersion(homeDir)
  const all = own ? [own, ...others] : others
  const works = all.filter(({ version }) => version !== failed)
  const pool = works.length > 0 ? works : all
  const elsewhere = pool.filter((core) => core !== own)
  return (ownLast && elsewhere.length > 0 ? elsewhere : pool).reduce<DaemonCore | null>(
    (best, core) => (best === null || isNewerSemver(core.version, best.version) ? core : best),
    null,
  )
}

const PACKAGE_RUNNER = /[\\/](?:_npx|bunx-[^\\/]+|dlx|dlx-[^\\/]+)[\\/]/

export function insideEngineSession(env: NodeJS.ProcessEnv = process.env): boolean {
  return typeof env.ROVE_TASK_ID === "string" && env.ROVE_TASK_ID !== ""
}

export function mayLead(invocation: readonly string[], env: NodeJS.ProcessEnv = process.env): boolean {
  if (readRoveEnv("NO_LEAD", env) === "1" || insideEngineSession(env)) return false
  return !isSourceCore(invocation) && !PACKAGE_RUNNER.test(invocation.at(-1) ?? "")
}

export type DaemonVerdict = "lead" | "gone" | "follow" | "leave"

export function daemonVerdict(facts: {
  readonly mine: string
  readonly daemon: string | undefined
  readonly onDisk: boolean | null
  readonly dev?: boolean
  readonly held?: boolean
  readonly breaks?: boolean
  readonly mayLead?: boolean
}): DaemonVerdict {
  const { mine, daemon, onDisk } = facts
  if (!daemon) return "leave"
  if (onDisk === false && facts.mayLead) return isNewerSemver(mine, daemon) && !facts.breaks ? "lead" : "gone"
  if (facts.dev) return "leave"
  if (isNewerSemver(mine, daemon)) return facts.mayLead && !facts.held && !facts.breaks ? "lead" : "leave"
  return isNewerSemver(daemon, mine) && onDisk ? "follow" : "leave"
}

export function restartGoesDown(core: DaemonCore, next: string | null): boolean {
  const onDisk = versionOnDisk(core.invocation)
  if (onDisk === null || isNewerSemver(core.version, onDisk)) return false
  return next === null || isNewerSemver(core.version, next)
}
