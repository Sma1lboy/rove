import { expect, test } from "bun:test"
import { heldCommit } from "../src/inbox/held-commit.ts"

test("rows taken back before the delay ends are never handled, even when the timer still fires", () => {
  const timers: (() => void)[] = []
  const handled: string[][] = []
  const held = heldCommit<string>(5000, (rows) => handled.push([...rows]), {
    set: (run) => timers.push(run),
    clear: () => {},
  })
  held.hold(["a", "b"])
  expect(held.drop()).toEqual(["a", "b"])
  for (const fire of timers) fire()
  expect(handled).toEqual([])

  held.hold(["c"])
  for (const fire of timers) fire()
  expect(handled).toEqual([["c"]])
})
