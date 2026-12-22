import { readFileSync } from "node:fs"
import { writeTextAtomicSync } from "../daemon/infra/json-file.ts"
import { withLockSync } from "../daemon/infra/lockfile.ts"
import { OWNER_ONLY_FILE_MODE } from "../daemon/infra/owner-only.ts"
import { builtinModsPath } from "./mod-paths.ts"

export const BUILTIN_MOD_IDS = ["kanban", "issues", "magpie"] as const
export type BuiltinModId = (typeof BUILTIN_MOD_IDS)[number]

export interface BuiltinModInfo {
  readonly id: BuiltinModId
  readonly name: string
  readonly description: string
}

export const BUILTIN_MODS: readonly BuiltinModInfo[] = [
  {
    id: "kanban",
    name: "Kanban",
    description: "Stories as a Backlog / In progress / Parked / Done board, with the `rove api issue-*` store",
  },
  {
    id: "issues",
    name: "Issues",
    description: "Open GitHub issues for the selected project via `gh`, with `rove api workitem-*`",
  },
  {
    id: "magpie",
    name: "Magpie",
    description: "Bots can run on any model in Magpie on this computer",
  },
]

export function isBuiltinModId(value: string): value is BuiltinModId {
  return (BUILTIN_MOD_IDS as readonly string[]).includes(value)
}

const TEST_OVERRIDE_ENV = "ROVE_TEST_BUILTIN_MODS"

export function installedBuiltinMods(homeDir?: string): readonly BuiltinModId[] {
  const override = process.env[TEST_OVERRIDE_ENV]
  if (override !== undefined) return BUILTIN_MOD_IDS.filter((id) => override.split(",").includes(id))
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(builtinModsPath(homeDir), "utf8"))
  } catch {
    return []
  }
  const listed = raw && typeof raw === "object" ? (raw as { installed?: unknown }).installed : undefined
  if (!Array.isArray(listed)) return []
  return BUILTIN_MOD_IDS.filter((id) => listed.includes(id))
}

export function isBuiltinModInstalled(id: BuiltinModId, homeDir?: string): boolean {
  return installedBuiltinMods(homeDir).includes(id)
}

export function setBuiltinModInstalled(id: BuiltinModId, installed: boolean, homeDir?: string): void {
  const path = builtinModsPath(homeDir)
  withLockSync(`${path}.lock`, () => {
    const current = new Set(installedBuiltinMods(homeDir))
    if (installed) current.add(id)
    else current.delete(id)
    const next = BUILTIN_MOD_IDS.filter((mod) => current.has(mod))
    writeTextAtomicSync(path, `${JSON.stringify({ installed: next }, null, 2)}\n`, OWNER_ONLY_FILE_MODE)
  })
}

export const MOD_NOT_INSTALLED = "MOD_NOT_INSTALLED"

export function builtinModMissingMessage(id: BuiltinModId): string {
  const mod = BUILTIN_MODS.find((m) => m.id === id)
  return `the ${mod?.name ?? id} mod is not installed; install it with \`rove mod install ${id}\` or from Settings → Mods`
}

export function requireBuiltinMod(id: BuiltinModId, homeDir?: string): void {
  if (!isBuiltinModInstalled(id, homeDir)) throw new Error(`${MOD_NOT_INSTALLED}: ${builtinModMissingMessage(id)}`)
}
