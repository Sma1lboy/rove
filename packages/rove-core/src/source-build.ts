import { execFileSync } from "node:child_process"
import { fileURLToPath } from "node:url"

export interface SourceBuild {
  readonly commit: string | null
}

let cached: SourceBuild | null | undefined

export function sourceBuild(moduleUrl: string = import.meta.url): SourceBuild | null {
  if (!moduleUrl.endsWith(".ts")) return null
  if (cached !== undefined) return cached
  let commit: string | null = null
  try {
    commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      env: process.env,
      cwd: fileURLToPath(new URL(".", moduleUrl)),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 2_000,
    }).trim()
  } catch {}
  cached = { commit }
  return cached
}
