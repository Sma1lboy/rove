import { AlertWatch, farSessions } from "@sma1lboy/rove-core/lib/pure/notify-state.ts"
import { expect, it } from "vitest"

const far = (stale = false) => farSessions([{ id: "f", machine: { id: "far", stale } }])
const ask = (at: number) => ({ taskId: "f", tabId: "tab-1", state: "decision_needed", at, episodeKey: "e" })

function watch() {
  const w = new AlertWatch(0)
  const rang: string[] = []
  const look = (state: string, asks: object[] = [], there = far()) =>
    w.next(new Map([["f", state]]), asks as never, ({ taskId, kind }) => rang.push(`${taskId}:${kind}`), there)
  return { w, rang, look }
}

it("the first look at a computer is silent, and what happens there after it rings once", () => {
  const { w, rang, look } = watch()
  w.next(new Map(), [], () => rang.push("early"))
  look("permission_needed", [ask(1)])
  expect(rang).toEqual([])
  look("running")
  look("permission_needed", [ask(2)])
  look("permission_needed", [ask(2)])
  expect(rang).toEqual(["f:needs_input"])
})

it("a dropped link and its return replay nothing; what changed meanwhile rings", () => {
  const { w, rang, look } = watch()
  w.next(new Map(), [], () => {})
  look("running")
  look("permission_needed", [ask(1)])
  rang.length = 0
  look("", [ask(1)], far(true))
  look("permission_needed", [ask(1)])
  expect(rang).toEqual([])
  look("", [ask(1)], far(true))
  look("permission_needed", [ask(9)])
  expect(rang).toEqual(["f:needs_input"])
})
