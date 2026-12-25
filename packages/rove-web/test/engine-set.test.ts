import { expect, test } from "bun:test"
import { fitSet, modelLabel, setLabel, setPins } from "../src/engine-pick/engine-set.ts"

const claude = { id: "claude", name: "Claude", effortLevels: ["low", "high"], models: [{ id: "opus" }] }

test("a remembered pick only comes back when the engine still takes it", () => {
  expect(fitSet(claude, { model: "opus", effort: "high" })).toEqual({ engine: "claude", model: "opus", effort: "high" })
  expect(fitSet(claude, { model: "opus", effort: "ultra" })).toEqual({ engine: "claude", model: "opus", effort: "" })
  expect(fitSet({ ...claude, acceptsModel: false, effortLevels: [] }, { model: "opus", effort: "high" })).toEqual({
    engine: "claude",
    model: "",
    effort: "",
  })
})

test("only what was picked is sent, and the button names all of it", () => {
  const set = { engine: "claude", model: "opus", effort: "high" }
  expect(setPins(set)).toEqual({ model: "opus", effort: "high" })
  expect(setPins({ ...set, model: "", effort: "" })).toEqual({})
  expect(setLabel(claude, set, "")).toBe("Claude · Opus · high")
  expect(setLabel(claude, { ...set, model: "", effort: "" }, "")).toBe("Claude")
  expect(modelLabel(claude, "team/own-model")).toBe("team/own-model")
})
