import { execFileSync } from "node:child_process"
import { hostname } from "node:os"

export const plainHost = (host: string): string => host.replace(/\.(local|lan|home|localdomain)$/i, "")

let cached: string | null = null

export function computerName(): string {
  if (cached !== null) return cached
  let name = ""
  if (process.platform === "darwin") {
    try {
      name = execFileSync("scutil", ["--get", "ComputerName"], { encoding: "utf8", timeout: 1000 }).trim()
    } catch {}
  }
  cached = name || plainHost(hostname())
  return cached
}
