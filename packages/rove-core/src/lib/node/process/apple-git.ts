import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { delimiter, join } from "node:path"
import { installShim } from "@sma1lboy/rove-core/engine/core/rove-cli-shim.ts"
import { roveStateDir } from "@sma1lboy/rove-core/env.ts"
import { whichNow } from "@sma1lboy/rove-core/lib/node/process/which.ts"
import { quoteShellArg } from "@sma1lboy/rove-core/lib/pure/shell-command.ts"
import { resolveLoginShell } from "@sma1lboy/rove-daemon/daemon/infra/platform-shell.js"
import { firstGitOnPath } from "@sma1lboy/rove-daemon/daemon/worktree/git-binary.ts"

const STUB = "/usr/bin/git"
const USUAL_TOOLS = ["/Library/Developer/CommandLineTools", "/Applications/Xcode.app/Contents/Developer"]

export const QUIET_GIT = `#!/bin/sh
if /usr/bin/xcode-select -p >/dev/null 2>&1; then exec ${STUB} "$@"; fi
echo "git is not installed on this Mac: it comes with Apple's command line developer tools (xcode-select --install)" >&2
exit 127
`

const quietDir = (): string => join(roveStateDir(), "bin", "no-git")

const pathWithoutQuiet = (env: NodeJS.ProcessEnv): string =>
  (env.PATH ?? "")
    .split(delimiter)
    .filter((dir) => dir !== quietDir())
    .join(delimiter)

function developerTools(): boolean {
  if (USUAL_TOOLS.some((dir) => existsSync(join(dir, "usr/bin/git")))) return true
  return spawnSync("/usr/bin/xcode-select", ["-p"], { stdio: "ignore", timeout: 5000 }).status === 0
}

export interface AppleGitProbe {
  readonly platform?: NodeJS.Platform
  readonly tools?: () => boolean
}

export function appleGitMissing(env: NodeJS.ProcessEnv = process.env, probe: AppleGitProbe = {}): boolean {
  if ((probe.platform ?? process.platform) !== "darwin") return false
  return firstGitOnPath(pathWithoutQuiet(env)) === STUB && !(probe.tools ?? developerTools)()
}

export function gitReady(env: NodeJS.ProcessEnv = process.env): boolean {
  if (process.platform === "win32") return Boolean(whichNow("git")) && existsSync(resolveLoginShell())
  return firstGitOnPath(pathWithoutQuiet(env)) !== null && !appleGitMissing(env)
}

export function keepAppleGitQuiet(env: NodeJS.ProcessEnv = process.env, probe: AppleGitProbe = {}): void {
  if (!appleGitMissing(env, probe)) return
  try {
    installShim(join(quietDir(), "git"), QUIET_GIT)
    env.PATH = [quietDir(), pathWithoutQuiet(env)].join(delimiter)
  } catch {}
}

export function quietGitLine(env: NodeJS.ProcessEnv = process.env): string {
  return env.PATH?.split(delimiter)[0] === quietDir() ? `export PATH=${quoteShellArg(quietDir())}:"$PATH"\n` : ""
}
