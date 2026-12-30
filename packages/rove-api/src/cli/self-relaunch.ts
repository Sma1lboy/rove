import { spawnSync } from "node:child_process"
import { type RestorableRenderer, restoreTerminal } from "@sma1lboy/rove-core/lib/pure/display/restore-terminal.ts"

import { isNewerSemver } from "@sma1lboy/rove-core/version.ts"

export type SelfRefreshPlan =
  | { readonly kind: "unavailable"; readonly reason: "install-gone" }
  | { readonly kind: "current" }
  | { readonly kind: "refresh"; readonly restartDaemon: boolean }

export interface SelfRefreshInputs {
  readonly daemonVersion: string | null
  readonly clientVersion: string
  readonly staleInstall: string | null
  readonly daemonRestarting: boolean
}

export function planSelfRefresh(inputs: SelfRefreshInputs): SelfRefreshPlan {
  if (inputs.staleInstall) return { kind: "unavailable", reason: "install-gone" }
  const stale = !!inputs.daemonVersion && inputs.daemonVersion !== inputs.clientVersion
  const behind = !!inputs.daemonVersion && isNewerSemver(inputs.daemonVersion, inputs.clientVersion)
  if (inputs.daemonRestarting || behind) return { kind: "refresh", restartDaemon: false }
  if (stale) return { kind: "refresh", restartDaemon: true }
  return { kind: "current" }
}

export type RelaunchProcess = {
  readonly execPath: string
  readonly execArgv: readonly string[]
  readonly argv: readonly string[]
}

export function selfRelaunchArgv(proc: RelaunchProcess): readonly string[] {
  return [proc.execPath, ...proc.execArgv, ...proc.argv.slice(1)]
}

export async function relaunchSelf(opts: {
  readonly renderer: RestorableRenderer | null | undefined
  readonly notice?: string
  readonly proc?: RelaunchProcess
  readonly env?: NodeJS.ProcessEnv
  readonly stdin?: "ignore"
}): Promise<never> {
  await restoreTerminal(opts.renderer)
  const argv = selfRelaunchArgv(opts.proc ?? process)
  const [command, ...args] = argv as [string, ...string[]]
  if (opts.notice) process.stdout.write(`\n${opts.notice}\n`)
  const execve = (process as { execve?: (path: string, argv: readonly string[], env: NodeJS.ProcessEnv) => never })
    .execve
  if (execve) {
    try {
      execve(command, argv, opts.env ?? process.env)
    } catch {}
  }
  const result = spawnSync(command, args, {
    stdio: [opts.stdin ?? "inherit", "inherit", "inherit"],
    env: opts.env ?? process.env,
  })
  if (result.error) {
    process.stderr.write(
      `\nrove: could not relaunch (${result.error.message}). Start rove again from your shell; run rove doctor if it still fails.\n`,
    )
    process.exit(1)
  }
  process.exit(result.status ?? 0)
}
