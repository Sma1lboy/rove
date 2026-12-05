import { loadStateFile } from "../state/store.ts"

export const CONTRIB_ENGINE_IDS: readonly string[] = [
  "gemini",
  "opencode",
  "cursor",
  "grok",
  "droid",
  "amp",
  "devin",
  "qodercli",
  "cline",
  "kiro",
  "maki",
  "antigravity",
  "hermes",
  "kilo",
  "mastracode",
]

export const pluginEngineMap = new Map<string, unknown>()

export function pluginEngineIds(): readonly string[] {
  return [...pluginEngineMap.keys()]
}

function customEngineIds(): readonly string[] {
  const raw = loadStateFile().customEngineIds
  if (!Array.isArray(raw)) return []
  return raw.filter((s): s is string => typeof s === "string" && s.trim().length > 0)
}

export function knownRegisteredEngineIds(): readonly string[] {
  return [...new Set([...CONTRIB_ENGINE_IDS, ...customEngineIds(), ...pluginEngineIds()])]
}
