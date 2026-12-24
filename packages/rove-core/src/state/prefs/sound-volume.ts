import { loadStateFile } from "../store"

export const SOUND_VOLUME_KEY = "notifications.sound.volume"

export const DEFAULT_SOUND_VOLUME = 0.4

export const SOUND_VOLUME_STEPS: readonly number[] = [0.1, 0.25, 0.4, 0.6, 0.8, 1]

export function normalizeSoundVolume(value: unknown): number {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number.parseFloat(value.trim()) : Number.NaN
  if (!Number.isFinite(n)) return DEFAULT_SOUND_VOLUME
  return Math.min(1, Math.max(0, n))
}

export function nextSoundVolume(volume: number): number {
  const current = normalizeSoundVolume(volume)
  const above = SOUND_VOLUME_STEPS.findIndex((step) => step > current + 1e-9)
  return SOUND_VOLUME_STEPS[above < 0 ? 0 : above] as number
}

export function persistedSoundVolume(): number {
  return normalizeSoundVolume(loadStateFile()[SOUND_VOLUME_KEY])
}
