import { messageResetAt } from "@sma1lboy/rove-daemon/daemon/quota/quota-message.ts"
import { expect, it } from "vitest"

const NOW = new Date(2026, 11, 31, 0, 38).getTime()

it("reads the day Codex names when a limit ends on another day, in this computer's time", () => {
  const note =
    "You’ve hit your usage limit. Visit https://chatgpt.com/settings/usage to purchase more credits or try again at Jan 5th, 2027 6:01 PM."
  expect(messageResetAt(note, NOW)).toBe(new Date(2027, 0, 5, 18, 1).getTime())
  expect(messageResetAt(note, new Date(2027, 0, 6).getTime())).toBeNull()
})

it("still reads a time without a day", () => {
  expect(messageResetAt("You’ve hit your usage limit. Try again at 6:01 PM.", NOW)).toBe(
    new Date(2026, 11, 31, 18, 1).getTime(),
  )
})
