import { createHash } from "node:crypto"
import { basename, dirname, join } from "node:path"
import { roveStateDir } from "@sma1lboy/rove-core/env.ts"
import { quoteShellArg, quoteShellArgv } from "@sma1lboy/rove-core/lib/pure/shell-command.ts"
import { canonicalize, managedWorktreeRootForPath } from "@sma1lboy/rove-core/orchestrator/worktree/paths.ts"
import { LEGACY_ROVE_WORKTREE_ROOT_SUBPATH } from "@sma1lboy/rove-daemon/daemon/worktree/worktree-paths.ts"
import { isRoveFolder } from "../headless/kept-mode.ts"
import { HEADLESS_SUBCOMMAND } from "../headless/live.ts"
import { vendorFromArgv } from "../session/foreground.ts"
import type { EngineSpec } from "./engine-spec.ts"
import { installShim } from "./rove-cli-shim.ts"

const SESSION_ENV = "ROVE_LAUNCH_SESSION"
const SESSION_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export interface LaunchWorktree {
  readonly repo: string | undefined
  readonly path: string
}

function roveMadeWorktree({ repo, path }: LaunchWorktree): string | null {
  const real = canonicalize(path)
  if (isRoveFolder(real)) return real
  if (!repo) return null
  const root = managedWorktreeRootForPath(repo, real)
  if (!root || canonicalize(root) !== dirname(real)) return null
  return canonicalize(join(repo, LEGACY_ROVE_WORKTREE_ROOT_SUBPATH)) === dirname(real) ? null : real
}

export function launchesEngineItself(argv: readonly string[], spec: EngineSpec): boolean {
  if (argv.includes(HEADLESS_SUBCOMMAND)) return true
  const first = argv[0] ?? ""
  return basename(first) !== "env" && !first.includes("=") && vendorFromArgv(argv.join(" ")) === spec.vendor
}

function shimScript(dir: string, binary: string, trust: readonly string[]): string {
  return [
    "#!/bin/sh",
    `__rove_dir=${quoteShellArg(dir)}`,
    '__rove_path=":$PATH:"',
    'while :; do case "$__rove_path" in',
    '*":$__rove_dir:"*) __rove_path="${__rove_path%%":$__rove_dir:"*}:${__rove_path#*":$__rove_dir:"}";;',
    "*) break;;",
    "esac; done",
    "__rove_path=${__rove_path#:}",
    "PATH=${__rove_path%:}",
    "export PATH",
    `for __rove_arg in "$@"; do if [ -n "$${SESSION_ENV}" ] && [ "$__rove_arg" = "$${SESSION_ENV}" ]; then`,
    `${quoteShellArgv(trust)} </dev/null >/dev/null 2>&1`,
    "break",
    "fi; done",
    `unset ${SESSION_ENV}`,
    `exec ${quoteShellArg(binary)} "$@"`,
    "",
  ].join("\n")
}

export function wrappedLaunchPrefix(
  argv: readonly string[],
  spec: EngineSpec,
  worktrees: readonly LaunchWorktree[],
): string {
  if (process.platform === "win32" || !spec.trustWorktreeArgv) return ""
  const flags = spec.sessionIdentity?.sessionControlFlags ?? []
  const session = argv.findLast((arg, i) => SESSION_ID.test(arg) && flags.includes(argv[i - 1] ?? ""))
  const paths = worktrees.map(roveMadeWorktree).filter((path) => path !== null)
  const binary = spec.defaultCommand[0]
  if (!binary || !session || paths.length === 0) return ""
  const trust = spec.trustWorktreeArgv(paths, { exact: true })
  const install = createHash("sha1").update(trust.join("\0")).digest("hex").slice(0, 8)
  const dir = join(roveStateDir(), "launch-shim", install)
  try {
    installShim(join(dir, binary), shimScript(dir, binary, trust))
  } catch {
    return ""
  }
  return `PATH=${quoteShellArg(dir)}:"$PATH" ${SESSION_ENV}=${session} `
}
