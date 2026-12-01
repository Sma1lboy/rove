import { execFileSync } from "node:child_process"
import { hostname } from "node:os"

/** A network hostname as a person would say it: `Mac.lan` → `Mac`. */
export const plainHost = (host: string): string => host.replace(/\.(local|lan|home|localdomain)$/i, "")

let cached: string | null = null

/** What the owner calls this computer: macOS's Computer Name ("Jackson's MacBook Pro"), else the plain hostname. */
export function computerName(): string {
  if (cached !== null) return cached
  let name = ""
  if (process.platform === "darwin") {
    try {
      name = execFileSync("scutil", ["--get", "ComputerName"], { encoding: "utf8", timeout: 1000 }).trim()
    } catch {
      // No scutil answer: the hostname below.
    }
  }
  cached = name || plainHost(hostname())
  return cached
}
