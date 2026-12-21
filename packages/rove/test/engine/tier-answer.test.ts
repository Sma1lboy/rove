import { readChoiceAnswer, readJevAnswer, readPlainAnswer } from "@sma1lboy/rove-core/engine/routing/tier-answer.ts"
import { describe, expect, it } from "vitest"

const ok = { choice: "standard", confidence: 0.6, probabilities: { swift: 0.2, standard: 0.5, deep: 0.3 } }

describe("readChoiceAnswer", () => {
  it("accepts a well-formed answer", () => {
    expect(readChoiceAnswer(ok)).toMatchObject({ ok: true })
  })

  it("refuses a choice outside the enum we offered — the one check that is about safety", () => {
    expect(readChoiceAnswer({ ...ok, choice: "urgent" })).toMatchObject({ ok: false })
    expect(readChoiceAnswer({ ...ok, choice: 2 })).toMatchObject({ ok: false })
  })

  it("refuses probability keys that are not exactly the enum", () => {
    expect(readChoiceAnswer({ ...ok, probabilities: { swift: 0.5, standard: 0.5 } })).toMatchObject({ ok: false })
    expect(
      readChoiceAnswer({ ...ok, probabilities: { swift: 0.2, standard: 0.5, deep: 0.2, urgent: 0.1 } }),
    ).toMatchObject({ ok: false })
  })

  it("refuses an EXTRA tier even when the three we asked about are perfectly well-formed", () => {
    expect(
      readChoiceAnswer({ ...ok, probabilities: { swift: 0.2, standard: 0.5, deep: 0.3, urgent: 0 } }),
    ).toMatchObject({ ok: false })
  })

  it.each([Number.NaN, -0.1, 1.2, "0.5", null])("refuses %j, which is not a probability", (bad) => {
    expect(readChoiceAnswer({ ...ok, probabilities: { ...ok.probabilities, deep: bad } })).toMatchObject({ ok: false })
  })

  it("refuses a choice that is not the argmax of its own distribution", () => {
    expect(readChoiceAnswer({ ...ok, choice: "swift" })).toMatchObject({ ok: false })
  })

  it.each([
    { swift: 0.2, standard: 0.5, deep: 0.29 },
    { swift: 0.2, standard: 0.5, deep: 0.31 },
  ])("tolerates an off-by-a-cent sum (%j) and passes the numbers through UNSCALED", (probabilities) => {
    const read = readChoiceAnswer({ choice: "standard", confidence: 0.5, probabilities })
    expect(read).toMatchObject({ ok: true })
    expect(read.ok && read.value.probabilities).toEqual(probabilities)
  })

  it("refuses a distribution that does not sum to 1 within tolerance", () => {
    expect(readChoiceAnswer({ ...ok, probabilities: { swift: 0.1, standard: 0.2, deep: 0.3 } })).toMatchObject({
      ok: false,
    })
    expect(readChoiceAnswer({ ...ok, probabilities: { swift: 0.2, standard: 0.5, deep: 0.27 } })).toMatchObject({
      ok: false,
    })
    expect(readChoiceAnswer({ ...ok, probabilities: { swift: 0.2, standard: 0.5, deep: 0.33 } })).toMatchObject({
      ok: false,
    })
  })

  it("accepts a TIE — the argmax check refuses a choice that is beaten, not one that is matched", () => {
    const tied = { choice: "swift", confidence: 0.4, probabilities: { swift: 0.5, standard: 0.5, deep: 0 } }
    expect(readChoiceAnswer(tied)).toMatchObject({ ok: true })
  })

  it("refuses a missing or out-of-range confidence", () => {
    expect(readChoiceAnswer({ ...ok, confidence: undefined })).toMatchObject({ ok: false })
    expect(readChoiceAnswer({ ...ok, confidence: 1.4 })).toMatchObject({ ok: false })
  })
})

describe("readJevAnswer", () => {
  it("reaches the verdict through the envelope, and refuses one that is not there", () => {
    expect(readJevAnswer({ model: "jev-1.13.0", answers: { verdict: ok } })).toMatchObject({ ok: true })
    expect(readJevAnswer({ model: "jev-1.13.0", answers: {} })).toMatchObject({ ok: false })
    expect(readJevAnswer({ model: "jev-1.13.0" })).toMatchObject({ ok: false })
    expect(readJevAnswer("deep")).toMatchObject({ ok: false })
  })
})

describe("readPlainAnswer", () => {
  it("takes a tier and a confidence, and reports no distribution it was not given", () => {
    const read = readPlainAnswer({ tier: "deep", confidence: 0.8 })
    expect(read).toEqual({ ok: true, value: { tier: "deep", confidence: 0.8 } })
  })

  it("refuses a tier outside the enum and a confidence that is not one", () => {
    expect(readPlainAnswer({ tier: "urgent", confidence: 0.8 })).toMatchObject({ ok: false })
    expect(readPlainAnswer({ tier: "deep", confidence: "high" })).toMatchObject({ ok: false })
    expect(readPlainAnswer("deep")).toMatchObject({ ok: false })
  })
})
