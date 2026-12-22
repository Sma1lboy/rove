import { loadStateFile } from "@sma1lboy/rove-core/state/store.ts"

export const MAX_LIVE_ENGINES_KEY = "engine.maxLiveSessions"

export function normalizeMaxLiveEngines(value: unknown): number | undefined {
  const n =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value.trim())
        : Number.NaN
  return Number.isInteger(n) && n > 0 ? n : undefined
}

export function persistedMaxLiveEngines(): number | undefined {
  return normalizeMaxLiveEngines(loadStateFile()[MAX_LIVE_ENGINES_KEY])
}
