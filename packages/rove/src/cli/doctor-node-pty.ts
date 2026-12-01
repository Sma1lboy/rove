import { readdirSync, statSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"

export type SpawnHelper = { path: string; executable: boolean }

export function installedSpawnHelpers(): SpawnHelper[] {
  let pkg: string
  try {
    pkg = dirname(createRequire(import.meta.url).resolve("node-pty/package.json"))
  } catch {
    return []
  }
  const prebuilds = join(pkg, "prebuilds")
  let arches: string[]
  try {
    arches = readdirSync(prebuilds).filter((name) => name.startsWith("darwin-"))
  } catch {
    return []
  }
  const helpers: SpawnHelper[] = []
  for (const arch of arches) {
    const path = join(prebuilds, arch, "spawn-helper")
    try {
      helpers.push({ path, executable: (statSync(path).mode & 0o100) !== 0 })
    } catch {}
  }
  return helpers
}

export function spawnHelperDoctorLines(helpers: readonly SpawnHelper[]): { lines: string[]; broken: string[] } {
  const broken = helpers.filter((helper) => !helper.executable).map((helper) => helper.path)
  if (helpers.length === 0) return { lines: ["node-pty: ? no darwin spawn-helper found next to node-pty"], broken }
  if (broken.length === 0) return { lines: [`node-pty: ✓ spawn-helper executable (${helpers.length} arch)`], broken }
  return {
    lines: [
      "node-pty: ✗ spawn-helper is not executable — every node-pty PTY spawn fails",
      ...broken.map((path) => `          ${path}`),
      `          → chmod 755 ${broken.join(" ")}`,
    ],
    broken,
  }
}
