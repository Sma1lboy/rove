import { loadStateFile, nonEmptyStrings } from "../../state/store.ts"

export const CONTRIB_ENGINE_IDS: readonly string[] = [
  "antigravity",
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
  "gemini",
  "hermes",
  "kilo",
  "mastracode",
  "qwen",
  "codebuddy",
  "vibe",
  "crush",
  "dcode",
]

export const modEngineMap = new Map<string, unknown>()

export function modEngineIds(): readonly string[] {
  return [...modEngineMap.keys()]
}

export function knownRegisteredEngineIds(): readonly string[] {
  return [...new Set([...CONTRIB_ENGINE_IDS, ...nonEmptyStrings(loadStateFile().customEngineIds), ...modEngineIds()])]
}
