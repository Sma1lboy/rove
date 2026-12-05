import { constants, accessSync, existsSync } from "node:fs"
import { join } from "node:path"

export const DISCLAIM_HELPER_NAME = "rove-disclaim"
export const NO_DISCLAIM_ENV = "ROVE_DESKTOP_NO_DISCLAIM"

export interface DisclaimSpawn {
  readonly command: string
  readonly args: string[]
  readonly disclaimed: boolean
}

export interface DisclaimOptions {
  readonly platform?: NodeJS.Platform
  readonly env?: NodeJS.ProcessEnv
  readonly helperPath?: string | null
  readonly searchDirs?: readonly string[]
  readonly isExecutable?: (path: string) => boolean
}

const extraSearchDirs: string[] = []

export function registerDisclaimSearchDir(dir: string): void {
  if (dir && !extraSearchDirs.includes(dir)) extraSearchDirs.push(dir)
}

function isDisabled(env: NodeJS.ProcessEnv): boolean {
  const raw = env[NO_DISCLAIM_ENV]?.trim().toLowerCase()
  return raw === "1" || raw === "true" || raw === "yes"
}

function defaultIsExecutable(path: string): boolean {
  if (!existsSync(path)) return false
  try {
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

function defaultSearchDirs(): string[] {
  const dirs: string[] = []
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  if (typeof resourcesPath === "string" && resourcesPath.length > 0) dirs.push(resourcesPath)
  dirs.push(...extraSearchDirs)
  return dirs
}

export function resolveDisclaimHelper(opts?: DisclaimOptions): string | null {
  const platform = opts?.platform ?? process.platform
  if (platform !== "darwin") return null
  const env = opts?.env ?? process.env
  if (isDisabled(env)) return null
  const check = opts?.isExecutable ?? defaultIsExecutable
  if (opts && "helperPath" in opts) {
    return opts.helperPath && check(opts.helperPath) ? opts.helperPath : null
  }
  const dirs = opts?.searchDirs ?? defaultSearchDirs()
  for (const dir of dirs) {
    const candidate = join(dir, DISCLAIM_HELPER_NAME)
    if (check(candidate)) return candidate
  }
  return null
}

export function wrapSpawnWithDisclaim(command: string, args: readonly string[], opts?: DisclaimOptions): DisclaimSpawn {
  const helper = resolveDisclaimHelper(opts)
  if (!helper || command === helper) {
    return { command, args: [...args], disclaimed: false }
  }
  return { command: helper, args: [command, ...args], disclaimed: true }
}
