import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { homeDir } from "../env.ts"
import { roveCliInvocation } from "../lib/node/process/invocation.ts"
import { spawnDetached } from "../lib/node/process/spawn-detached.ts"
import type { MachineEntry } from "./registry.ts"

export const UNREACHABLE_FOR_MS = 60_000
const RECHECK_IN_BACKGROUND_MS = 60 * 60_000

type Address = Pick<MachineEntry, "alias" | "host" | "user" | "port" | "relay" | "sandbox">

function stampPath(alias: string, home: string): string {
  return join(home, ".rove", "machines", alias, "unreachable.json")
}

function addressOf(entry: Address): string {
  return JSON.stringify([entry.host, entry.user, entry.port, entry.relay?.id, entry.sandbox?.id])
}

export function markUnreachable(entry: Address, forMs = UNREACHABLE_FOR_MS, home = homeDir()): void {
  const path = stampPath(entry.alias, home)
  try {
    mkdirSync(join(path, ".."), { recursive: true, mode: 0o700 })
    writeFileSync(path, JSON.stringify({ address: addressOf(entry), until: Date.now() + forMs }))
  } catch {}
}

export function clearUnreachable(alias: string, home = homeDir()): void {
  try {
    rmSync(stampPath(alias, home), { force: true })
  } catch {}
}

export function knownUnreachable(
  entry: Address,
  home = homeDir(),
  recheck: (alias: string) => void = recheckInBackground,
): boolean {
  try {
    const stamp = JSON.parse(readFileSync(stampPath(entry.alias, home), "utf8")) as { address?: string; until?: number }
    if (stamp.address !== addressOf(entry)) return false
    const expired = Date.now() - Number(stamp.until)
    if (!(expired < RECHECK_IN_BACKGROUND_MS)) return false
    if (expired >= 0) {
      markUnreachable(entry, UNREACHABLE_FOR_MS, home)
      recheck(entry.alias)
    }
    return true
  } catch {
    return false
  }
}

export async function deletedHere(taskId: string, home = homeDir()): Promise<boolean> {
  try {
    const index = JSON.parse(await readFile(join(home, ".rove", "tasks.json"), "utf8")) as {
      removed?: { id?: string }[]
    }
    return index.removed?.some((gone) => gone.id === taskId) === true
  } catch {
    return false
  }
}

export function recheckInBackground(alias: string): void {
  const [cmd = "", ...argv] = roveCliInvocation({ sameInstall: true })
  spawnDetached(cmd, [...argv, "api", "pty-list", "--machine", alias])
}
