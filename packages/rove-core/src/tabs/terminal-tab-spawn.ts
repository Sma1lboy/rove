import { NESTED_ENGINE_ENV_RESET } from "@sma1lboy/rove-core/engine/hooks/hook-events.ts"
import type { FirstPrompt } from "@sma1lboy/rove-core/engine/session/first-prompt.ts"
import { INSTALLER_PATH } from "@sma1lboy/rove-core/lib/node/process/installer-dirs.ts"
import { remoteShellInput } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import type { VendorId } from "@sma1lboy/rove-core/types/vendor.ts"

export interface TabSpawn {
  readonly command: readonly string[]
  readonly initialInput?: string
  readonly firstMessage?: FirstPrompt
  readonly engineBin?: string
  readonly engineVendor?: VendorId
}

const SHELL_SAFE_ARG = /^[A-Za-z0-9@%+=:,./_-]+$/

export function shellCommandLine(argv: readonly string[]): string {
  return argv.map((a) => (SHELL_SAFE_ARG.test(a) ? a : `'${a.replaceAll("'", "'\\''")}'`)).join(" ")
}

export function shellSpawn(argv: readonly string[], shell: string, env?: Readonly<Record<string, string>>): TabSpawn {
  const pairs = Object.entries(env ?? {})
  const full = pairs.length > 0 ? ["env", ...pairs.map(([k, v]) => `${k}=${v}`), ...argv] : argv
  return { command: [shell], initialInput: `${shellCommandLine(full)}\r` }
}

export function shellTabInput(
  taskId: string,
  tabId: string,
  worktree: string,
  extraEnv?: readonly (readonly [name: string, value: string])[],
): string {
  return shellIdentityInput(taskId, tabId, extraEnv) + remoteShellInput(worktree)
}

export function shellIdentityInput(
  taskId: string,
  tabId: string,
  extraEnv: readonly (readonly [name: string, value: string])[] = [],
): string {
  const task = shellCommandLine([taskId])
  const tab = shellCommandLine([tabId])
  const extra = extraEnv.map(([name, value]) => ` ${name}=${shellCommandLine([value])}`).join("")
  return ` export ROVE_TASK_ID=${task} ROVE_TAB_ID=${tab}${NESTED_ENGINE_ENV_RESET}${extra} PATH=${INSTALLER_PATH} && clear\r`
}
