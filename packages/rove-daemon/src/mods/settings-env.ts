import { mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { writeTextAtomicSync } from "../daemon/infra/json-file.ts"
import { withLockSync } from "../daemon/infra/lockfile.ts"
import { OWNER_ONLY_DIR_MODE, OWNER_ONLY_FILE_MODE } from "../daemon/infra/owner-only.ts"
import { type ModManifest, qualifiedActionId, readModManifest } from "./manifest.ts"
import { modConfigDir } from "./mod-paths.ts"
import { tightenModPermissions } from "./permissions.ts"
import { loadModRegistry } from "./registry.ts"

function envPath(modId: string, homeDir?: string): string {
  return join(modConfigDir(modId, homeDir), ".env")
}

export function readModSettings(modId: string, homeDir?: string): Record<string, string> {
  let text: string
  try {
    text = readFileSync(envPath(modId, homeDir), "utf8")
  } catch {
    return {}
  }
  const out: Record<string, string> = {}
  for (const line of text.split("\n")) {
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/)
    if (m) out[m[1] as string] = m[2] as string
  }
  return out
}

function oneLine(value: string): string {
  return value.replace(/[\r\n]/g, "")
}

function mergeEnvText(text: string, values: Record<string, string>): string {
  const lines = text ? text.split("\n") : []
  const remaining = { ...values }
  const next: string[] = []
  for (const line of lines) {
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=/)
    const key = m?.[1]
    if (key && key in remaining) {
      const value = oneLine(remaining[key] as string)
      delete remaining[key]
      if (value !== "") next.push(`${key}=${value}`)
      continue
    }
    next.push(line)
  }
  for (const [key, raw] of Object.entries(remaining)) {
    const value = oneLine(raw)
    if (value !== "") next.push(`${key}=${value}`)
  }
  while (next.length > 0 && next[next.length - 1] === "") next.pop()
  return next.length > 0 ? `${next.join("\n")}\n` : ""
}

export function writeModSettings(modId: string, values: Record<string, string>, homeDir?: string): void {
  const path = envPath(modId, homeDir)
  mkdirSync(modConfigDir(modId, homeDir), { recursive: true, mode: OWNER_ONLY_DIR_MODE })
  withLockSync(`${path}.lock`, () => {
    let text = ""
    try {
      text = readFileSync(path, "utf8")
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err
    }
    writeTextAtomicSync(path, mergeEnvText(text, values), OWNER_ONLY_FILE_MODE)
  })
  tightenModPermissions(modId, homeDir)
}

export function findFileHandler(fileName: string, homeDir?: string): { qualifiedAction: string } | null {
  for (const entry of loadModRegistry(homeDir).mods) {
    if (!entry.enabled) continue
    let manifest: ModManifest
    try {
      manifest = readModManifest(entry.root).manifest
    } catch {
      continue
    }
    for (const handler of manifest.fileHandlers) {
      try {
        if (new RegExp(handler.pattern, "i").test(fileName)) {
          return { qualifiedAction: qualifiedActionId(entry.id, handler.action) }
        }
      } catch {}
    }
  }
  return null
}
