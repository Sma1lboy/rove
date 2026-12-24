import { createHash } from "node:crypto"
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join, sep } from "node:path"
import { SANDBOX_TTL_MS } from "@sma1lboy/rove-daemon/daemon/worktree/sandbox-watch.ts"

export { SANDBOX_TTL_MS }
export const LEASE_HEARTBEAT_MS = 5 * 60 * 1000

export interface ExpiredLease {
  readonly path: string
  readonly home: string
}

export const leasePath = (dir: string, home: string): string =>
  join(dir, createHash("sha256").update(home).digest("hex").slice(0, 16))

export function isThrowawayHome(
  home: string,
  base: string,
  tempRoots: readonly string[] = defaultTempRoots(),
): boolean {
  return [base, ...tempRoots].some((root) => home === root || home.startsWith(root.endsWith(sep) ? root : root + sep))
}

function defaultTempRoots(): string[] {
  const roots = [tmpdir(), "/tmp", "/private/tmp"]
  return [...roots, ...roots.filter((root) => existsSync(root)).map((root) => realpathSync(root))]
}

export function touchLease(dir: string, home: string): void {
  mkdirSync(dir, { recursive: true })
  writeFileSync(leasePath(dir, home), home)
}

export function dropLease(dir: string, home: string): void {
  rmSync(leasePath(dir, home), { force: true })
}

export function expiredLeases(dir: string, now: number, ttlMs = SANDBOX_TTL_MS): ExpiredLease[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .map((entry) => join(dir, entry))
    .filter((path) => now - statSync(path).mtimeMs >= ttlMs)
    .map((path) => ({ path, home: readFileSync(path, "utf8") }))
}
