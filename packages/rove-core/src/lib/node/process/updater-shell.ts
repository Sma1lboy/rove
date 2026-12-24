import { resolveLoginShell } from "@sma1lboy/rove-daemon/daemon/infra/platform-shell.js"
import { t } from "../../../i18n/index.ts"
import { ROVE_PRODUCT_NAME } from "../../../product.ts"
import { DEFAULT_RELEASE_CHANNEL } from "../../../release-channels.ts"
import {
  CURRENT_VERSION,
  UPDATE_SCRIPT_URL,
  recommendedGlobalInstallCommand,
  updateCommandFor,
} from "../../../version.ts"
import { downloadThenRun } from "../../pure/shell-command.ts"

export interface UpdatePlan {
  readonly command: string
  readonly args: string[]
  readonly display: string
}

export function updatePlan(target?: string): UpdatePlan {
  const failed = t("update.downloadFailed", { version: CURRENT_VERSION, cli: ROVE_PRODUCT_NAME })
  const args = target === undefined || target === DEFAULT_RELEASE_CHANNEL ? [] : [target]
  return {
    command: updaterShell(),
    args: ["-c", downloadThenRun(UPDATE_SCRIPT_URL, args, failed)],
    display: updateCommandFor(target),
  }
}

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
