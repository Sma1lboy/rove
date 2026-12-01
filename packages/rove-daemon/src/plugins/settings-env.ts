import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { OWNER_ONLY_DIR_MODE, OWNER_ONLY_FILE_MODE } from "../daemon/owner-only.ts"
import { type PluginManifest, qualifiedActionId, readPluginManifest } from "./manifest.ts"
import { tightenPluginPermissions } from "./permissions.ts"
import { pluginConfigDir } from "./plugin-paths.ts"
import { loadPluginRegistry } from "./registry.ts"

function envPath(pluginId: string, homeDir?: string): string {
  return join(pluginConfigDir(pluginId, homeDir), ".env")
}

export function readPluginSettings(pluginId: string, homeDir?: string): Record<string, string> {
  let text: string
  try {
    text = readFileSync(envPath(pluginId, homeDir), "utf8")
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

export function writePluginSettings(pluginId: string, values: Record<string, string>, homeDir?: string): void {
  const path = envPath(pluginId, homeDir)
  let lines: string[] = []
  try {
    lines = readFileSync(path, "utf8").split("\n")
  } catch {}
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
  mkdirSync(pluginConfigDir(pluginId, homeDir), { recursive: true, mode: OWNER_ONLY_DIR_MODE })
  writeFileSync(path, next.length > 0 ? `${next.join("\n")}\n` : "", { mode: OWNER_ONLY_FILE_MODE })
  tightenPluginPermissions(pluginId, homeDir)
}

export function findFileHandler(fileName: string, homeDir?: string): { qualifiedAction: string } | null {
  for (const entry of loadPluginRegistry(homeDir).plugins) {
    if (!entry.enabled) continue
    let manifest: PluginManifest
    try {
      manifest = readPluginManifest(entry.root).manifest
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
