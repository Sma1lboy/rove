import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readdirSync, renameSync } from "node:fs"
import { join } from "node:path"
import { ROVE_PRODUCT_NAME } from "@sma1lboy/rove-core/product.ts"
import { updateModRegistry } from "@sma1lboy/rove-core/state/integrations/mod-registry.ts"
import { modCheckoutDir, modConfigDir, modDataDir, modStateDir } from "@sma1lboy/rove-daemon/mods/mod-paths.ts"
import { writeOutdatedCache } from "@sma1lboy/rove-daemon/mods/outdated-cache.ts"
import { type ModRegistryEntry, loadModRegistry, removeModEntry } from "@sma1lboy/rove-daemon/mods/registry.ts"
import { ModCliError, installMod } from "./mod-install.ts"

interface OutdatedRow {
  readonly id: string
  readonly spec: string
  readonly version: string
  readonly localSha: string | null
  readonly remoteSha: string | null
  readonly behind: boolean
}

function gitOut(args: string[], cwd?: string): string | null {
  try {
    return execFileSync("git", args, {
      env: process.env,
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim()
  } catch {
    return null
  }
}

function checkEntry(entry: ModRegistryEntry & { source: { kind: "github"; spec: string } }): OutdatedRow {
  const repoSpec = entry.source.spec.split("/").slice(0, 2).join("/")
  const localSha = gitOut(["rev-parse", "HEAD"], modCheckoutDir(entry.id))
  const remote = gitOut(["ls-remote", `https://github.com/${repoSpec}.git`, "HEAD"])
  const remoteSha = remote ? (remote.split(/\s+/)[0] ?? null) : null
  return {
    id: entry.id,
    spec: entry.source.spec,
    version: entry.version,
    localSha,
    remoteSha,
    behind: Boolean(localSha && remoteSha && localSha !== remoteSha),
  }
}

function listOutdated(): OutdatedRow[] {
  const rows = loadModRegistry()
    .mods.filter(
      (p): p is ModRegistryEntry & { source: { kind: "github"; spec: string } } => p.source.kind === "github",
    )
    .map(checkEntry)
  writeOutdatedCache(rows.filter((r) => r.behind).map((r) => r.id))
  return rows
}

export function printOutdated(): void {
  const rows = listOutdated()
  if (rows.length === 0) {
    console.log("no GitHub-installed mods.")
    return
  }
  for (const r of rows) {
    const status = r.behind
      ? "update available"
      : r.remoteSha === null
        ? "remote unreachable"
        : r.localSha === null
          ? "local sha unreadable"
          : "up to date"
    console.log(`${r.id}  v${r.version}  ${status}`)
  }
}

function migrateRenamedMod(oldId: string, newId: string): void {
  for (const dirOf of [modConfigDir, modStateDir]) {
    const from = dirOf(oldId)
    const to = dirOf(newId)
    if (!existsSync(from)) continue
    mkdirSync(to, { recursive: true })
    for (const entry of readdirSync(from)) {
      if (existsSync(join(to, entry))) continue
      renameSync(join(from, entry), join(to, entry))
    }
  }
  updateModRegistry((registry) => removeModEntry(registry, oldId))
  console.log(`renamed ${oldId} → ${newId}: settings and state carried over, old entry unregistered`)
  console.log(`  leftover checkout (safe to remove): ${modDataDir(oldId)}`)
}

export async function updateMods(ids: readonly string[], opts: { all: boolean; yes: boolean }): Promise<void> {
  const rows = listOutdated()
  let targets: OutdatedRow[]
  const unreachable = opts.all ? rows.filter((r) => r.remoteSha === null).map((r) => r.id) : []
  if (opts.all) {
    targets = rows.filter((r) => r.behind)
    if (targets.length === 0 && unreachable.length === 0) {
      console.log("all mods up to date.")
      return
    }
  } else {
    if (ids.length === 0) throw new ModCliError("update takes mod ids or --all")
    targets = ids.map((id) => {
      const row = rows.find((r) => r.id === id)
      if (!row) throw new ModCliError(`\`${id}\` is not a GitHub-installed mod; see \`${ROVE_PRODUCT_NAME} mod list\``)
      return row
    })
  }
  for (const target of targets) {
    if (!target.behind && !ids.includes(target.id)) continue
    console.log(`updating ${target.id} (${target.spec})…`)
    const installedId = await installMod(target.spec, { yes: opts.yes })
    if (installedId !== target.id) migrateRenamedMod(target.id, installedId)
  }
  if (targets.length > 0) listOutdated()
  if (unreachable.length > 0)
    throw new ModCliError(`could not reach GitHub to check ${unreachable.join(", ")}; not updated`)
}
