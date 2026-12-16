import { join } from "node:path"
import { roveStateDir } from "@sma1lboy/rove-core/env.ts"

export function voiceDir(): string {
  return process.env.ROVE_VOICE_HOME || join(roveStateDir(), "voice")
}

export function voicePort(): number {
  const raw = Number(process.env.ROVE_VOICE_PORT || "")
  return Number.isInteger(raw) && raw > 0 && raw < 65_536 ? raw : 8791
}

export interface VoiceHealth {
  readonly up: boolean
  readonly ready: boolean
  readonly model: string | null
  readonly warmMs: number | null
  readonly error: string | null
}

const DOWN: VoiceHealth = { up: false, ready: false, model: null, warmMs: null, error: null }

export async function voiceHealth(): Promise<VoiceHealth> {
  try {
    const res = await fetch(`http://127.0.0.1:${voicePort()}/health`, { signal: AbortSignal.timeout(2000) })
    if (!res.ok) return DOWN
    const body = (await res.json()) as { ready?: boolean; model?: string; warm_ms?: number | null; error?: string }
    return {
      up: true,
      ready: body.ready === true,
      model: body.model ?? null,
      warmMs: body.warm_ms ?? null,
      error: body.error ?? null,
    }
  } catch {
    return DOWN
  }
}
