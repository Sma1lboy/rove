import { existsSync, mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type WaitingFollowUp, followUps, takeFollowUp } from "@sma1lboy/rove-core/engine/headless/follow-ups.ts"
import { createHostShutdown } from "@sma1lboy/rove-core/engine/headless/host-control.ts"
import { expect, it } from "vitest"

it.each(["interrupt", "completion"])("hands a bot follow-up to the engine once when %s wins", async (first) => {
  const events: string[] = []
  let working = true
  const pending = followUps(
    () => working,
    ({ text }) => {
      working = true
      events.push(text)
    },
    () => events.push("interrupt"),
  )
  pending.add("1", "next")
  if (first === "interrupt") await pending.now("1")
  expect(events).toEqual(first === "interrupt" ? ["interrupt"] : [])
  working = false
  pending.drain()
  await pending.now("1")
  working = false
  pending.drain()
  expect(events).toEqual(first === "interrupt" ? ["interrupt", "next"] : ["next"])
})

it("publishes order and send-now state, and takes one item back at most once", async () => {
  const seen: (readonly WaitingFollowUp[])[] = []
  const sent: string[] = []
  let working = true
  const pending = followUps(
    () => working,
    ({ text }) => sent.push(text),
    () => {},
    null,
    (waiting) => seen.push(waiting),
  )
  expect(seen.at(-1)).toEqual([])
  pending.add("1", "one")
  pending.add("2", "two")
  pending.add("3", "three")
  expect(seen.at(-1)?.map((item) => item.id)).toEqual(["1", "2", "3"])
  expect(await pending.now("2")).toBe("now")
  expect(seen.at(-1)?.map((item) => [item.id, item.sending === true])).toEqual([
    ["2", true],
    ["1", false],
    ["3", false],
  ])
  expect(await pending.now("2")).toBe("sending")
  expect(await pending.cancel("2")).toEqual({ ok: false, reason: "sending" })
  pending.unlock()
  expect(seen.at(-1)?.some((item) => item.sending)).toBe(false)
  expect(await pending.cancel("1")).toEqual({ ok: true })
  expect(await pending.cancel("1")).toEqual({ ok: false, reason: "not-found" })
  working = false
  pending.drain()
  expect(sent).toEqual(["two"])
  expect(await pending.now("3")).toBe("now")
  expect(sent).toEqual(["two", "three"])
  expect(seen.at(-1)).toEqual([])
})

it("sends a waiting item at once when the host has gone quiet, without waiting for another turn end", async () => {
  const sent: string[] = []
  const interrupts: string[] = []
  let working = true
  const pending = followUps(
    () => working,
    ({ text }) => sent.push(text),
    () => interrupts.push("interrupt"),
  )
  pending.add("1", "one")
  pending.add("2", "two")
  working = false
  expect(await pending.now("2")).toBe("now")
  expect(sent).toEqual(["two"])
  expect(interrupts).toEqual([])
  expect(pending.waiting().map((item) => item.id)).toEqual(["1"])
})

it("a follow-up still waiting when the host stops goes in after it starts again, once and in order", () => {
  const path = join(mkdtempSync(join(tmpdir(), "rove-follow-ups-")), "t.tab-1.follow-ups")
  const sent: string[] = []
  let working = true
  const host = () =>
    followUps(
      () => working,
      ({ text }) => {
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

it("keeps waiting follow-ups on disk when shutdown closes a busy session", async () => {
  const path = join(mkdtempSync(join(tmpdir(), "rove-follow-ups-")), "t.tab-1.follow-ups")
  const sent: string[] = []
  let working = true
  const pending = followUps(
    () => working,
    ({ text }) => sent.push(text),
    () => {},
    path,
  )
  pending.add("1", "one")
  const realExit = process.exit
  let exitCode: number | undefined
  let exited!: () => void
  const done = new Promise<void>((resolve) => {
    exited = resolve
  })
  process.exit = ((code: number) => {
    exitCode = code
    exited()
  }) as never
  try {
    const shutdown = createHostShutdown({
      stopControl: () => {},
      session: {
        close: () => {
          working = false
          pending.drain()
        },
        done: Promise.resolve(),
      } as never,
      live: { clearTimer: () => {} } as never,
      livePath: null,
      controlPath: null,
      reporter: { report: async () => {}, close: () => {} } as never,
      turn: {} as never,
      beforeClose: () => pending.stop(),
    })
    shutdown(0)
    await done
    expect(exitCode).toBe(0)
    expect(sent).toEqual([])
    expect(existsSync(path)).toBe(true)
  } finally {
    process.exit = realExit
  }
})
