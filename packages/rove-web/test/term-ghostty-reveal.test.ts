import { expect, test } from "bun:test"
import type { GhosttyTerminal } from "../src/ghostty/terminal.ts"
import { createReveal } from "../src/terminal/ghostty/term-ghostty-reveal.ts"

function mounted() {
  let fail: (err: Error) => void = () => {}
  let gone = false
  let shown = 0
  const read = new Promise((_, reject) => {
    fail = reject
  })
  const gterm = { readViewport: () => read } as unknown as GhosttyTerminal
  const reveal = createReveal(
    gterm,
    {} as HTMLElement,
    () => shown++,
    () => gone,
  )
  return {
    reveal,
    shown: () => shown,
    failRead: (message: string) => fail(new Error(message)),
    dispose() {
      gone = true
      fail(new Error("Terminal disposed"))
    },
  }
}

const settle = () => new Promise((ok) => setTimeout(ok, 0))

test("closing a terminal while its first screen is being read raises no page error and never counts as shown", async () => {
  const t = mounted()
  t.reveal.painted(true)
  t.dispose()
  await settle()
  t.reveal.painted(false)
  expect(t.shown()).toBe(0)
})

test("a terminal whose first screen cannot be read is shown anyway", async () => {
  const t = mounted()
  t.reveal.painted(true)
  t.failRead("Terminal worker failed")
  await settle()
  expect(t.shown()).toBe(1)
})
