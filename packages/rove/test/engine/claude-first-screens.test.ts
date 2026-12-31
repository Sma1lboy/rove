import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { skipClaudeFirstScreens } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/onboarding.ts"
import { afterEach, beforeEach, expect, it } from "vitest"

let home = ""
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rove-claude-first-"))
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

const config = () => JSON.parse(readFileSync(join(home, ".claude.json"), "utf8"))
const write = (doc: unknown) => writeFileSync(join(home, ".claude.json"), JSON.stringify(doc))

it("after a sign-in through Rove, Claude starts at the work and keeps the rest of its settings", () => {
  write({ oauthAccount: { emailAddress: "a@example.com" }, userID: "u" })
  skipClaudeFirstScreens(home)
  expect(config()).toEqual({
    oauthAccount: { emailAddress: "a@example.com" },
    userID: "u",
    hasCompletedOnboarding: true,
  })
})

it("leaves Claude's first screens to a person who is not signed in", () => {
  write({ userID: "u" })
  skipClaudeFirstScreens(home)
  expect(config()).toEqual({ userID: "u" })
})
