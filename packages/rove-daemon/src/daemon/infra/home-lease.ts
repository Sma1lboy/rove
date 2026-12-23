import { existsSync } from "node:fs"
import { readFile } from "node:fs/promises"
import { join } from "node:path"
import { ROVE_STATE_DIR_BASENAME } from "../../compat-env.ts"

export interface HomeOwnerClaim {
  readonly pid: number
  readonly socketPath: string
}

export function daemonHomeOwnerPath(homeDir: string): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "daemon.owner")
}

export function parseHomeOwnerClaim(raw: string): HomeOwnerClaim | null {
  const at = raw.indexOf(":")
  const pid = Number(raw.slice(0, at))
  const socketPath = raw.slice(at + 1).trim()
  if (at <= 0 || !Number.isSafeInteger(pid) || pid <= 0 || !socketPath) return null
  return { pid, socketPath }
}

export async function readHomeOwnerClaim(homeDir: string): Promise<HomeOwnerClaim | null> {
  try {
    return parseHomeOwnerClaim(await readFile(daemonHomeOwnerPath(homeDir), "utf8"))
  } catch (err) {
    if (err instanceof Error && "code" in err && err.code === "ENOENT") return null
    throw err
  }
}

async function openLeaseDatabase(path: string) {
  if (typeof Bun !== "undefined") {
    const { Database } = await import("bun:sqlite")
    return new Database(path, { create: true })
  }
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite")
  return new DatabaseSync(path)
}

function isLeaseBusy(err: unknown): boolean {
  return (
    err instanceof Error && (("code" in err && err.code === "SQLITE_BUSY") || ("errcode" in err && err.errcode === 5))
  )
}

export async function acquireLeaseDatabase(path: string) {
  for (let attempt = 0; ; attempt++) {
    const database = await openLeaseDatabase(path)
    try {
      database.exec("PRAGMA busy_timeout = 0; BEGIN EXCLUSIVE")
      return database
    } catch (err) {
      database.close()
      if (!isLeaseBusy(err) || attempt >= 4) throw err
      await new Promise((resolve) => setTimeout(resolve, 10 + Math.random() * 20))
    }
  }
}

export async function heldHomeOwnerPid(homeDir: string, socketPath: string): Promise<number | null> {
  const claim = await readHomeOwnerClaim(homeDir).catch(() => null)
  const lock = `${daemonHomeOwnerPath(homeDir)}.lock`
  if (claim?.socketPath !== socketPath || !existsSync(lock)) return null
  try {
    const database = await acquireLeaseDatabase(lock)
    database.close()
    return null
  } catch (err) {
    return isLeaseBusy(err) ? claim.pid : null
  }
}
