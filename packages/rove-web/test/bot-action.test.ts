import { expect, test } from "bun:test"
import { botAction, botAvatar, botHidden } from "../src/bots.ts"

test("a bot's avatar follows what it is doing", () => {
  expect(botAction("running")).toBe("working")
  expect(botAction("running", 1)).toBe("waiting")
  expect(botAction("needs-input")).toBe("waiting")
  expect(botAction("unseen")).toBe("done")
  expect(botAction(undefined)).toBe("idle")
  const bot = { repo: "rove" }
  expect(botAvatar(bot)).toEndWith(".png")
  expect(botAvatar(bot, "working")).toEndWith("-working.webp")
})

test("check-ins and a reply that is only the quiet mark stay out of the chat", () => {
  const routine = '[ROVE ROUTINE] "Alfred check-in" run #3 — when done, report\n\n[check-in] Nobody wrote this'
  expect(botHidden({ role: "user", text: routine })).toBe(true)
  expect(botHidden({ role: "user", text: "[wake] hello" })).toBe(true)
  expect(botHidden({ role: "user", text: "what is new?" })).toBe(false)
  expect(botHidden({ role: "assistant", text: " [quiet]\n" })).toBe(true)
  expect(botHidden({ role: "assistant", text: "[quiet] but the build is red" })).toBe(false)
})
