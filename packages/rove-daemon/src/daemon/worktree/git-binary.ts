import { execFileSync } from "node:child_process"
import { constants, accessSync } from "node:fs"
import { delimiter, join } from "node:path"

let resolved: string | undefined

export const firstGitOnPath = (path: string): string | null => firstOnPath("git", path)

export function firstOnPath(program: string, path: string): string | null {
  for (const dir of path.split(delimiter)) {
    if (!dir) continue
    const candidate = join(dir, program)
    try {
      accessSync(candidate, constants.X_OK)
      return candidate
    } catch {}
  }
  return null
}

export function resolveGitBinary(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  find: () => string = () => execFileSync("xcrun", ["--find", "git"], { encoding: "utf8", timeout: 5000 }).trim(),
): string {
  if (platform !== "darwin" || firstGitOnPath(env.PATH ?? "") !== "/usr/bin/git") return "git"
  try {
    const real = find()
    accessSync(real, constants.X_OK)
    return real
  } catch {
    return "git"
  }
}

export function gitBinary(): string {
  resolved ??= resolveGitBinary()
  return resolved
}
