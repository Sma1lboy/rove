import { join } from "node:path"
import { ROVE_STATE_DIR_BASENAME, readRoveEnv } from "../../compat-env.ts"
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
