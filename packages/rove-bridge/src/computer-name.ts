import { execFile, execFileSync } from "node:child_process"
import { hostname } from "node:os"

export const plainHost = (host: string): string => host.replace(/\.(local|lan|home|localdomain)$/i, "")

let cached: string | null = null
let warming: Promise<string> | null = null

export function warmComputerName(): Promise<string> {
  if (cached !== null) return Promise.resolve(cached)
  if (warming) return warming
  if (process.platform !== "darwin") {
    cached = plainHost(hostname())
    return Promise.resolve(cached)
  }
  warming = new Promise<string>((resolve) => {
    execFile("scutil", ["--get", "ComputerName"], { encoding: "utf8", timeout: 1000 }, (err, stdout) => {
      const name = !err && typeof stdout === "string" ? stdout.trim() : ""
      cached = name || plainHost(hostname())
      warming = null
      resolve(cached)
    })
  })
  return warming
}

export function computerName(): string {
  if (cached !== null) return cached
  if (warming !== null) return plainHost(hostname())
  let name = ""
  if (process.platform === "darwin") {
    try {
      name = execFileSync("scutil", ["--get", "ComputerName"], { encoding: "utf8", timeout: 1000 }).trim()
    } catch {}
  }
  cached = name || plainHost(hostname())
  return cached
}
