import {
  DEFAULT_SOUND_VOLUME,
  SOUND_VOLUME_STEPS,
  nextSoundVolume,
  normalizeSoundVolume,
} from "@sma1lboy/rove-core/state/prefs/sound-volume.ts"
import { describe, expect, it } from "vitest"

describe("normalizeSoundVolume", () => {
  it("clamps out-of-range numbers rather than letting them reach the scaler", () => {
    expect(normalizeSoundVolume(4)).toBe(1)
    expect(normalizeSoundVolume(-2)).toBe(0)
  })

  it.each([undefined, null, "loud", {}, [], Number.NaN, Number.POSITIVE_INFINITY])(
    "falls back to the default for unparseable %j",
    (junk) => {
      expect(normalizeSoundVolume(junk)).toBe(DEFAULT_SOUND_VOLUME)
    },
  )

  it("reads a numeric string, so a hand-edited state.json still works", () => {
    expect(normalizeSoundVolume("0.6")).toBe(0.6)
  })
})

describe("nextSoundVolume", () => {
  it("walks the steps in order and wraps at the top", () => {
    const walked = SOUND_VOLUME_STEPS.map((_, i) =>
      SOUND_VOLUME_STEPS.slice(0, i + 1).reduce((v) => nextSoundVolume(v), SOUND_VOLUME_STEPS[0] as number),
    )
    expect(walked[SOUND_VOLUME_STEPS.length - 1]).toBe(SOUND_VOLUME_STEPS[0])
  })

  it("advances a between-step value by exactly one level, never skipping", () => {
    expect(nextSoundVolume(0.33)).toBe(0.4)
    expect(nextSoundVolume(0.5)).toBe(0.6)
    expect(nextSoundVolume(0.7)).toBe(0.8)
    expect(nextSoundVolume(0.05)).toBe(0.1)
  })

  it("reaches the loudest step before wrapping, from a between-step value", () => {
    expect(nextSoundVolume(0.9)).toBe(1)
    expect(nextSoundVolume(1)).toBe(0.1)
  })
})
