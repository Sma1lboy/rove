import { existsSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { ROVE_STATE_DIR_BASENAME, readRoveEnv } from "../../compat-env.ts"
import { isNewerSemver } from "../../version.ts"
import { writeJsonAtomic } from "../infra/json-file.ts"

export interface DaemonCore {
  readonly version: string
  readonly invocation: readonly string[]
}

export function daemonCorePath(homeDir: string): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "daemon.core")
}

export function writeDaemonCore(homeDir: string, { version, invocation }: DaemonCore): Promise<void> {
  return writeJsonAtomic(daemonCorePath(homeDir), { version, invocation }, { compact: true })
}

export function isSourceCore(invocation: readonly string[]): boolean {
  return readRoveEnv("DEV") === "1" || (invocation.at(-1)?.endsWith(".ts") ?? false)
}

export function readDaemonCore(homeDir: string): DaemonCore | null {
  try {
    const { version, invocation } = JSON.parse(readFileSync(daemonCorePath(homeDir), "utf8"))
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

export function restartGoesDown(core: DaemonCore, next: string | null): boolean {
  const onDisk = versionOnDisk(core.invocation)
  if (onDisk === null || isNewerSemver(core.version, onDisk)) return false
  return next === null || isNewerSemver(core.version, next)
}
