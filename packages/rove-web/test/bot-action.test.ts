import { expect, test } from "bun:test"
import { botAction, botAvatar } from "../src/bots.ts"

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
