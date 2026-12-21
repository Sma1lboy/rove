import { resolveLoginShell } from "@sma1lboy/rove-daemon/daemon/infra/platform-shell.js"
import { recommendedGlobalInstallCommand } from "../../../version.ts"

type ShellDeps = {
  platform?: NodeJS.Platform
  env?: Readonly<Record<string, string | undefined>>
  exists?: (path: string) => boolean
}

export function updaterShell(deps: ShellDeps = {}): string {
  const platform = deps.platform ?? process.platform
  if (platform !== "win32") return "sh"
  return resolveLoginShell({ fallback: "/bin/sh", platform, env: deps.env, exists: deps.exists })
}

export function updaterShellFailureHint(deps: ShellDeps = {}): string | null {
  const platform = deps.platform ?? process.platform
  if (platform !== "win32") return null
  return [
    "The update script is POSIX shell. Rove runs it through Git for Windows'",
    "bash — the same shell every engine and terminal tab launches through.",
    "Install Git for Windows (https://git-scm.com/download/win), or update",
    "by hand:",
    `  ${recommendedGlobalInstallCommand()}`,
    "",
  ].join("\n")
}
