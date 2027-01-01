import { expect, test } from "bun:test"
import { Anim, framesOf, timing } from "../src/capabilities/animation-waapi.ts"

test("both keyframe forms", () => {
  expect(framesOf({ opacity: [1, 0] })).toEqual([
    { offset: 0, values: { opacity: "1" } },
    { offset: 1, values: { opacity: "0" } },
  ])
  expect(framesOf([{ translate: "4px" }, {}])).toEqual([{ offset: 0, values: { translate: "4px" } }])
  expect(timing(460)).toMatchObject({ duration: 460, count: 1, fill: "none", over: "linear" })
})

test("finish and cancel go in Chromium's order", async () => {
  const said: string[] = []
  const watch = (a: Anim, name: string) => {
    a.onfinish = () => said.push(`${name} onfinish ${a.playState}`)
    a.oncancel = () => said.push(`${name} oncancel ${a.playState}`)
    a.addEventListener("finish", () => said.push(`${name} listener`))
    a.finished.then(
      () => said.push(`${name} finished`),
      (e) => said.push(`${name} rejected ${e.name}`),
    )
  }
  watch(new Anim(5, () => {}), "a")
  const c = new Anim(500, () => {})
  watch(c, "c")
  c.cancel()
  expect(c.playState).toBe("idle")
  await Bun.sleep(30)
  expect(said).toEqual(["c rejected AbortError", "c oncancel idle", "a finished", "a onfinish finished", "a listener"])
})
