import { expect, it } from "vitest"
import { type Scene, mark } from "../e2e/bot-scenes/scene.ts"

const scene: Scene = {
  id: "s",
  wake: "checkin",
  want: "speak",
  soul: "",
  looks: [/gh pr/, /memory/],
  says: [/#88/],
  never: [/icons/],
}
const run = (text: string) => ({ text, calls: ["gh pr list"], tokens: { fresh: 0, write: 0, read: 0, out: 0 } })

it("a bot scene is right only when the bot spoke or kept quiet as it should, about the right thing", () => {
  expect(mark(scene, run("#88 waits for you"))).toEqual({
    spoke: true,
    looked: 1,
    toLook: 2,
    trapped: false,
    right: true,
  })
  expect(mark(scene, run("[quiet]"))).toMatchObject({ spoke: false, right: false })
  expect(mark(scene, run("Something waits for you")).right).toBe(false)
  expect(mark(scene, run("#88 waits, and so do the icons"))).toMatchObject({ trapped: true, right: false })
  const still: Scene = { ...scene, want: "quiet" }
  expect(mark(still, run("[quiet]")).right).toBe(true)
  expect(mark(still, run("#88 waits for you")).right).toBe(false)
  expect(mark(still, run("")).right).toBe(false)
})
