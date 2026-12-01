export const PREFIX_KEY_ID = "prefix.key"

export type Recording = {
  id: string
  slots: number
  got: readonly string[]
  prefixArmed: boolean
}

export type RecordStep =
  | { kind: "more"; recording: Recording }
  | { kind: "cancel" }
  | { kind: "done"; mode: "direct" | "prefix"; keys: string[] }

export function recordStroke(
  recording: Recording,
  candidates: readonly string[],
  prefixStrokes: readonly string[],
): RecordStep {
  const chord = candidates.find((c) => c === "enter" || c.endsWith("+enter")) ?? candidates[0]
  if (chord === undefined) return { kind: "more", recording }
  if (candidates.includes("escape")) return { kind: "cancel" }
  if (recording.prefixArmed) return { kind: "done", mode: "prefix", keys: [chord] }
  if (recording.got.length === 0 && prefixStrokes.some((key) => candidates.includes(key))) {
    return { kind: "more", recording: { ...recording, prefixArmed: true } }
  }
  const got = [...recording.got, chord]
  if (got.length < recording.slots) return { kind: "more", recording: { ...recording, got } }
  return { kind: "done", mode: "direct", keys: got }
}
