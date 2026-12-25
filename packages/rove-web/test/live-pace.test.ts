import { expect, test } from "bun:test"
import { createBusyHold } from "../src/transcript/live/busy-hold.ts"
import { type Pace, nextPace } from "../src/transcript/live/typing-pace.ts"

test("an engine that says its turn ended is idle at once, and its last words stay until the saved reply lands", () => {
  const hold = createBusyHold()
  hold.saw(true, "one", 0)
  hold.saw(true, "one two", 300)
  hold.heard("turn-complete", 400)
  expect(hold.saw(true, "one two", 410).working).toBe(true)
  expect(hold.saw(false, "one two", 450)).toEqual({ working: false, settling: true })
  expect(hold.saw(false, "", 460)).toEqual({ working: false, settling: true })
  expect(hold.saw(false, "", 1960)).toEqual({ working: false, settling: false })
})

test("a narrow terminal that never shows the busy footer stays busy through the reply, without flicker, then waits 1.5 seconds", () => {
  const hold = createBusyHold()
  const seen: boolean[] = []
  let words = ""
  hold.saw(false, words, 0)
  for (let now = 80; now <= 4000; now += 80) {
    if (now % 320 === 0) words += " word"
    seen.push(hold.saw(now % 720 === 0, words, now).working)
  }
  expect(seen.slice(seen.indexOf(true))).not.toContain(false)
  expect(hold.saw(false, words, 5300).working).toBe(true)
  expect(hold.saw(false, words, 5400).working).toBe(false)
})

test("the next turn, or work that goes on after an end signal, counts as busy again", () => {
  const hold = createBusyHold()
  hold.saw(false, "a", 0)
  hold.heard("turn-complete", 10)
  hold.heard("turn-start", 5000)
  expect(hold.saw(false, "a b", 5100).working).toBe(true)
  hold.heard("turn-complete", 6000)
  expect(hold.saw(true, "a b", 8000).working).toBe(true)
  expect(hold.saw(false, "a b c", 8100).working).toBe(true)
})

test("words are spread evenly until the next batch is due, so typing neither stalls nor falls behind", () => {
  let pace: Pace | null = null
  let left = 0
  for (let batch = 0; batch < 12; batch++) {
    left += 48
    pace = nextPace(pace, left, 1000 + batch * 240)
    const typed = (pace.cps * 240) / 1000
    if (batch > 5) {
      expect(typed).toBeGreaterThanOrEqual(48 * 0.9)
      expect(left - typed).toBeLessThan(5)
    }
    left = Math.max(0, left - typed)
  }
  expect(nextPace(pace, 1, 9000).cps).toBe(40)
})
