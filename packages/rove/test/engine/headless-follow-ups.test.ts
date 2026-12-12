import { followUps } from "@sma1lboy/rove-core/engine/headless/follow-ups.ts"
import { expect, it } from "vitest"

it.each(["interrupt", "completion"])("hands a bot follow-up to the engine once when %s wins", (first) => {
  const events: string[] = []
  let working = true
  const pending = followUps(
    () => working,
    (text) => {
      working = true
      events.push(text)
    },
    () => events.push("interrupt"),
  )
  pending.add("1", "next")
  if (first === "interrupt") pending.now("1")
  expect(events).toEqual(first === "interrupt" ? ["interrupt"] : [])
  working = false
  pending.drain()
  pending.now("1")
  working = false
  pending.drain()
  expect(events).toEqual(first === "interrupt" ? ["interrupt", "next"] : ["next"])
})
