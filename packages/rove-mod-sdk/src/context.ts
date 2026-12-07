/**
 * Parse the ROVE_MOD_* environment the host injects into every mod
 * command (see docs/MOD-AUTHORING.md § Environment contract). Pure env
 * reads — safe to call from any entrypoint kind.
 */

import type { ModEventEnvelope } from "./contract.ts"

export interface ModContext {
  /** Who you are and where your files live. */
  readonly modId: string
  readonly modRoot: string
  /** User-editable config dir (survives reinstall) — `.env` lives here. */
  readonly configDir: string
  /** Your durable state dir (survives reinstall). */
  readonly stateDir: string
  /** Exec this to call back into Rove. */
  readonly binPath: string
  /** Daemon unix socket for raw JSON frames. */
  readonly socketPath: string
  /** Set when Rove runs against a non-default home; pass it through. */
  readonly homeDir?: string
  /** Entrypoint-specific fields (absent outside that entrypoint kind). */
  readonly event?: string
  readonly taskId?: string
  readonly taskTitle?: string
  readonly actionId?: string
  readonly invokeCwd?: string
  readonly entrypointId?: string
}

function readCompat(env: NodeJS.ProcessEnv, suffix: string): string | undefined {
  return env[`ROVE_${suffix}`]
}

function required(env: NodeJS.ProcessEnv, suffix: string): string {
  const value = readCompat(env, suffix)
  if (!value) throw new Error(`ROVE_${suffix} is not set — is this process running as a Rove mod command?`)
  return value
}

/** Read the mod context from the environment. Throws off-host. */
export function modContext(env: NodeJS.ProcessEnv = process.env): ModContext {
  return {
    modId: required(env, "MOD_ID"),
    modRoot: required(env, "MOD_ROOT"),
    configDir: required(env, "MOD_CONFIG_DIR"),
    stateDir: required(env, "MOD_STATE_DIR"),
    binPath: required(env, "BIN_PATH"),
    socketPath: required(env, "SOCKET_PATH"),
    homeDir: readCompat(env, "HOME_DIR"),
    event: readCompat(env, "MOD_EVENT"),
    taskId: readCompat(env, "MOD_TASK_ID"),
    taskTitle: readCompat(env, "MOD_TASK_TITLE"),
    actionId: readCompat(env, "MOD_ACTION_ID"),
    invokeCwd: readCompat(env, "MOD_INVOKE_CWD"),
    entrypointId: readCompat(env, "MOD_ENTRYPOINT_ID"),
  }
}

/** Event envelope from `ROVE_MOD_EVENT_JSON` (or `ROVE_`); null outside `[[events]]`. */
export function modEvent(env: NodeJS.ProcessEnv = process.env): ModEventEnvelope | null {
  const raw = readCompat(env, "MOD_EVENT_JSON")
  if (!raw) return null
  return JSON.parse(raw) as ModEventEnvelope
}
