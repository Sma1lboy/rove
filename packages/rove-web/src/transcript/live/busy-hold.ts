export const HOLD_MS = 1500

export interface Held {
  readonly working: boolean
  readonly settling: boolean
}

const ENDS = ["turn-complete", "turn-failed", "turn-interrupted"]

export function createBusyHold() {
  let until = 0
  let ended: number | null = null
  let said: string | null = null
  return {
    heard(kind: string, now: number) {
      if (ENDS.includes(kind)) ended = now
      else if (kind === "turn-start") ended = null
    },
    saw(working: boolean, words: string, now: number): Held {
      if (ended !== null && working && now - ended > HOLD_MS) ended = null
      if (said !== null && words !== said) until = now + HOLD_MS
      said = words
      const quiet = now >= until
      return { working: working || (ended === null && !quiet), settling: !working && ended !== null && !quiet }
    },
  }
}
