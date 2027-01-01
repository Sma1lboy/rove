import { AlertWatch, type AskingEpisode, type TaskAlert } from "@sma1lboy/rove-core/lib/pure/notify-state.ts"
import { expect, it } from "vitest"

function watcher() {
  const watch = new AlertWatch(0)
  const calls: string[] = []
  const next = (state: string, interrupted?: AskingEpisode["interrupted"]) =>
    watch.next(
      new Map([["t", state]]),
      interrupted ? [{ taskId: "t", tabId: "tab-1", state: "dead", at: 5, interrupted }] : [],
      (alert: TaskAlert) => calls.push(`${alert.kind}${alert.ask ? ` ${alert.ask.tabId}` : ""}`),
    )
  return { next, calls }
}

it("an engine that dies mid-turn is not called out while Rove continues the session, and is once Rove tried and could not", () => {
  const { next, calls } = watcher()
  next("running")
  next("dead", { autoAt: 15 })
  next("dead", { resumingAt: 15 })
  next("", { resumingAt: 15 })
  expect(calls).toEqual([])
  next("", { needs: "Log in" })
  next("", { needs: "Log in" })
  expect(calls).toEqual(["error tab-1"])
})

it("a dead engine nobody continues is called out at once, and one the person told to wait is not called out after", () => {
  const left = watcher()
  left.next("running")
  left.next("dead", {})
  expect(left.calls).toEqual(["error"])

  const held = watcher()
  held.next("running")
  held.next("dead", { autoAt: 15 })
  held.next("dead", {})
  held.next("running")
  expect(held.calls).toEqual([])
})
