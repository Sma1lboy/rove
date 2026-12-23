import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { followUps, takeFollowUp } from "@sma1lboy/rove-core/engine/headless/follow-ups.ts"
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

it("a follow-up still waiting when the host stops goes in after it starts again, once and in order", () => {
  const path = join(mkdtempSync(join(tmpdir(), "rove-follow-ups-")), "t.tab-1.follow-ups")
  const sent: string[] = []
  let working = true
  const host = () =>
    followUps(
      () => working,
      (text) => {
        working = true
        sent.push(text)
      },
      () => {},
      path,
    )
  const before = host()
  for (const n of ["1", "2", "3"]) before.add(n, `message ${n}`)

  working = false
  const after = host()
  after.add("1", "message 1")
  after.drain()
  expect(sent).toEqual(["message 1"])

  expect(takeFollowUp(path, "2")).toBe(true)
  expect(takeFollowUp(path, "2")).toBe(false)
  working = false
  const last = host()
  last.drain()
  working = false
  last.drain()
  expect(sent).toEqual(["message 1", "message 3"])
})
