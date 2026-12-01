import type { SeatIndex } from "./mahjong-rules.ts"

export interface EngineSessionInput {
  readonly engineId?: string
  readonly engineName?: string
  readonly engineColor?: string
}

export interface EngineUsageInput {
  readonly label?: string
  readonly engineId?: string
  readonly engineColor?: string
}

export interface SeatedEngine {
  readonly id: string
  readonly name: string
  readonly color?: string
}

export interface SeatPlayer {
  readonly seat: SeatIndex
  readonly isHuman: boolean
  readonly engine: SeatedEngine | null
}

/**
 * Distinct local engines from Rove's `sessions` and `usage` slot data.
 * Never invents names: returns an empty list if no engine is present.
 */
export function collectLocalEngines(
  sessions: readonly EngineSessionInput[] | undefined,
  usage: readonly EngineUsageInput[] | undefined,
): SeatedEngine[] {
  const seen = new Set<string>()
  const engines: SeatedEngine[] = []

  for (const session of sessions ?? []) {
    const name = session.engineName?.trim() || session.engineId?.trim()
    if (!name) continue
    const key = (session.engineId?.trim() || name).toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    engines.push({ id: session.engineId?.trim() || key, name, color: session.engineColor })
  }

  for (const reading of usage ?? []) {
    const name = reading.label?.trim() || reading.engineId?.trim()
    if (!name) continue
    const key = (reading.engineId?.trim() || name).toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    engines.push({ id: reading.engineId?.trim() || key, name, color: reading.engineColor })
  }

  // Stable order so seats do not swap when sessions reorder in the sidebar.
  engines.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
  return engines
}

/**
 * Seat 0 is always the human. Seats 1..3 take the user's distinct local engines;
 * when fewer than three exist, engines repeat across seats (told apart by wind);
 * when none exist, `engine` is null and seats are named by wind only.
 */
export function deriveTableSeats(
  sessions: readonly EngineSessionInput[] | undefined,
  usage: readonly EngineUsageInput[] | undefined,
): readonly [SeatPlayer, SeatPlayer, SeatPlayer, SeatPlayer] {
  const engines = collectLocalEngines(sessions, usage)
  const opponent = (idx: number): SeatedEngine | null => (engines.length > 0 ? engines[idx % engines.length] : null)
  return [
    { seat: 0, isHuman: true, engine: null },
    { seat: 1, isHuman: false, engine: opponent(0) },
    { seat: 2, isHuman: false, engine: opponent(1) },
    { seat: 3, isHuman: false, engine: opponent(2) },
  ]
}
