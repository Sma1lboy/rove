import { terminalWaits } from "@sma1lboy/rove-api/cli/api/tabs/engine-screen.ts"
import type { ScreenRow } from "@sma1lboy/rove-core/types/screen-chat.ts"
import { expect, test } from "vitest"

const rule = "─".repeat(40)
const screen = (...lines: string[]): ScreenRow[] => lines.map((text) => (text ? [{ text }] : []))
const box = [rule, "❯", rule, "  ? for shortcuts"]
const terminal = { tail: ["Trust this folder?", "❯"], truncated: false, live: true }
const read = (rows: ScreenRow[] | null, vendor = "claude", live = true, fallbackReason = "history_missing") =>
  terminalWaits(
    vendor as never,
    { terminal: { ...terminal, live }, fallbackReason: fallbackReason as never },
    "T::tab-1",
    async () => rows,
  )

test("an empty input box means nothing was said yet, also after a question that was answered", async () => {
  expect(await read(screen(" Claude Code v2.1.358", "", ...box))).toEqual({ said: false })
  expect(await read(screen(" Claude Code v2.1.358", "", ...box), "claude", true, "history_unreadable")).toEqual({
    said: false,
  })
})

test("a reply on the screen of a conversation Rove cannot find means it was said, and is not empty", async () => {
  expect(await read(screen("⏺ The tests pass now.", "", ...box))).toEqual({ said: true })
})

test("a trust question is named, and a menu the chat cannot draw waits for the terminal", async () => {
  const trust = screen(
    rule,
    " Trust this folder?",
    "",
    " ❯ No, exit",
    "   Yes, I trust this folder",
    "",
    " enter to confirm · esc to cancel",
  )
  expect(await read(trust)).toEqual({ waits: "setup", asks: "trust" })
  const codex = screen(
    "  Do you trust the contents of this directory?",
    "",
    "› 1. Yes, continue",
    "  2. No, quit",
    "",
    "  Press enter to continue",
  )
  expect(await read(codex, "codex")).toEqual({ waits: "setup" })
})

test("nothing is claimed about an engine that starts, has ended or draws no box Rove knows", async () => {
  expect(await read(screen(" . '/tmp/rove-launch-1.sh'"))).toEqual({})
  expect(await read(screen("", ...box), "claude", false)).toEqual({})
  expect(await read(screen("", ...box), "bob")).toEqual({})
  expect(await read(screen("", ...box), "claude", true, "engine_unsupported")).toEqual({})
})
