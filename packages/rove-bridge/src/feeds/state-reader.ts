import { readFileSync, statSync } from "node:fs"

export function createStateReader(statePath: string): () => Record<string, unknown> {
  let stateCache: { mtimeMs: number; size: number; ctimeMs: number; value: Record<string, unknown> } | null = null
  return (): Record<string, unknown> => {
    try {
      const info = statSync(statePath, { throwIfNoEntry: false })
      if (!info) return {}
      if (
        stateCache &&
        stateCache.mtimeMs === info.mtimeMs &&
        stateCache.size === info.size &&
        stateCache.ctimeMs === info.ctimeMs
      ) {
        return stateCache.value
      }
      const raw: unknown = JSON.parse(readFileSync(statePath, "utf8"))
      const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {}
      stateCache = { mtimeMs: info.mtimeMs, size: info.size, ctimeMs: info.ctimeMs, value }
      return value
    } catch {
      return {}
    }
  }
}
