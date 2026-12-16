import { appendFileSync } from "node:fs"

const target = process.env.ROVE_SPAWN_PROFILE
export const spawnProfileOn = Boolean(target)

export function recordSpawn(site: string, argv: readonly string[], cwd?: string): void {
  if (!spawnProfileOn) return
  try {
    const row = { t: Date.now(), pid: process.pid, site, argv: argv.slice(0, 12), ...(cwd ? { cwd } : {}) }
    appendFileSync(target as string, `${JSON.stringify(row)}\n`)
  } catch {}
}
