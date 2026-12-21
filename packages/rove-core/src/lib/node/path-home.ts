import { homedir as osHomedir } from "node:os"
import { join } from "node:path"
import { pathWithin } from "@sma1lboy/rove-daemon/path-identity.ts"
import { homeDir } from "../../env.ts"

export function tildify(path: string, home = osHomedir()): string {
  const suffix = pathWithin(home, path)
  return suffix === null ? path : suffix ? `~/${suffix}` : "~"
}

export function expandTilde(path: string): string {
  if (path === "~") return homeDir()
  if (path.startsWith("~/") || (process.platform === "win32" && path.startsWith("~\\")))
    return join(homeDir(), path.slice(2))
  return path
}
