import { chmodSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { withLockSync } from "@sma1lboy/rove-daemon/daemon/infra/lockfile.ts"

export function readLinks<Link>(path: string, isLink: (raw: Record<string, unknown>) => boolean): Link[] {
  if (!existsSync(path)) return []
  try {
    const raw: unknown = JSON.parse(readFileSync(path, "utf8"))
    return Array.isArray(raw) ? raw.filter((link) => !!link && isLink(link)) : []
  } catch {
    // silent-catch-ok: an unreadable file means no link survives the restart, which is the safe side
    return []
  }
}

export function writeLinks(path: string, links: readonly unknown[]): void {
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, `${JSON.stringify(links, null, 2)}\n`, { mode: 0o600 })
  chmodSync(tmp, 0o600)
  renameSync(tmp, path)
}

export function changeLinks<Link>(
  path: string,
  isLink: (raw: Record<string, unknown>) => boolean,
  change: (links: readonly Link[]) => readonly Link[],
): void {
  withLockSync(`${path}.lock`, () => {
    const links = readLinks<Link>(path, isLink)
    const next = change(links)
    if (next.length !== links.length || next.some((link, i) => link !== links[i])) writeLinks(path, next)
  })
}
