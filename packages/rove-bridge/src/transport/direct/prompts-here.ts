import { execFileSync } from "node:child_process"
import { release } from "node:os"

export const DIRECT_LINK_KEY = "web.directLink"

const MACOS_15 = 24
const FIREWALL = "/usr/libexec/ApplicationFirewall/socketfilterfw"

export interface Here {
  readonly platform: NodeJS.Platform
  readonly release: string
  readonly env: Readonly<Record<string, string | undefined>>
  firewall(...args: string[]): string
}

export function asksOnThisComputer(here: Here): boolean {
  if (here.platform === "win32") return true
  if (here.platform !== "darwin") return false
  const fromAnApp = here.env.ROVE_WEB_STDIN_LEASE !== undefined
  const fromLaunchd = here.env.XPC_SERVICE_NAME?.startsWith("run.rove") === true
  if (Number.parseInt(here.release, 10) >= MACOS_15 && (fromAnApp || fromLaunchd)) return true
  if (/State = 0/.test(here.firewall("--getglobalstate"))) return false
  return !/permitted/.test(here.firewall("--getappblocked", process.execPath))
}

let asks: boolean | null = null

export function directAsksHere(): boolean {
  asks ??= asksOnThisComputer({
    platform: process.platform,
    release: release(),
    env: process.env,
    firewall: (...args) => {
      try {
        return execFileSync(FIREWALL, args, { encoding: "utf8", timeout: 2000, stdio: ["ignore", "pipe", "ignore"] })
      } catch {
        return ""
      }
    },
  })
  return asks
}

export function directLinkOn(state: Readonly<Record<string, unknown>>): boolean {
  const picked = state[DIRECT_LINK_KEY]
  return typeof picked === "boolean" ? picked : !directAsksHere()
}
