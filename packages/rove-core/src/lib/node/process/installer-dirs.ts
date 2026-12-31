import { delimiter, join } from "node:path"
import { userHome } from "../../../engine/core/vendor-home.ts"

const HOME_DIRS = [".local/bin", ".kimi-code/bin"]

function windowsDirs(home: string, env: NodeJS.ProcessEnv): string[] {
  const local = env.LOCALAPPDATA ?? join(home, "AppData", "Local")
  return [
    join(home, ".amp", "bin"),
    join(local, "Programs", "OpenAI", "Codex", "bin"),
    join(local, "omp"),
    join(local, "Microsoft", "WinGet", "Links"),
  ]
}

export function appendInstallerDirs(
  env: NodeJS.ProcessEnv = process.env,
  home: string = userHome(),
  platform: NodeJS.Platform = process.platform,
): void {
  const now = (env.PATH ?? "").split(delimiter).filter(Boolean)
  const dirs = [...HOME_DIRS.map((dir) => join(home, dir)), ...(platform === "win32" ? windowsDirs(home, env) : [])]
  env.PATH = [...now, ...dirs.filter((dir) => !now.includes(dir))].join(delimiter)
}

export const INSTALLER_PATH = `"$PATH:${HOME_DIRS.map((dir) => `$HOME/${dir}`).join(":")}"`

export const INSTALLER_PATH_LINE = `export PATH=${INSTALLER_PATH}\n`
