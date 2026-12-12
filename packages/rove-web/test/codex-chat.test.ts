import { expect, test } from "bun:test"
import { parseJsonl } from "@sma1lboy/rove-core/engine/codex-local/history-parse.ts"
import { screenChatParser } from "@sma1lboy/rove-core/engine/screen-chat.ts"
import { EMPTY, addPage } from "../src/transcript-data.ts"

const read = (...lines: string[]) => screenChatParser("codex")?.(lines.map((text) => [{ text }]))

test("Codex chat offers only explicit single-use shortcuts in the active approval overlay", () => {
  const prompt = [
    "  Would you like to run the following command?",
    "",
    "  Environment: local",
    "  $ printf ok",
    "› 1. Yes, proceed (y)",
    "  2. Yes, and don't ask again for these commands (p)",
    "  3. No, and tell Codex what to do differently (esc)",
    "  Press enter to confirm or esc to cancel",
  ]
  expect(read(...prompt)?.menu?.options.map((o) => o.keys)).toEqual(["y", "\x1b"])
  expect(
    read(
      "  Would you like to run the following",
      "  command?",
      ...prompt.slice(1, -2),
      "  3. No, and tell Codex what to do",
      "     differently (esc)",
      prompt.at(-1) ?? "",
    )?.menu?.body,
  ).toContain("$ printf ok")
  expect(read(...prompt, "› Ask Codex to do anything")?.menu).toBeNull()
  expect(read(...prompt.slice(1))?.menu).toBeNull()
})

test("only the active reply streams, and a quota notice remains readable while idle", () => {
  expect(read("• old", "› next", "• A short", "  reply", "• Working (2s • esc to interrupt)", "› ")?.blocks).toEqual([
    { kind: "text", parts: [{ kind: "para", inline: [{ text: "A short reply" }] }] },
  ])
  expect(read("■ Usage limit reached", "  Try again tomorrow", "", "› ")?.error).toBe(
    "Usage limit reached Try again tomorrow",
  )
})

test("a stopped turn survives a reload without becoming a new prompt", () => {
  const raw = JSON.stringify({
    type: "event_msg",
    timestamp: "2026-12-12T00:00:00Z",
    payload: { type: "turn_aborted", reason: "interrupted" },
  })
  expect(addPage(EMPTY, parseJsonl(raw, "s"), 0).entries).toMatchObject([{ role: "system", interrupted: true }])
})
