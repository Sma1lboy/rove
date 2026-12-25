import { expect, test } from "bun:test"
import { screenChatParser } from "@sma1lboy/rove-core/engine/screen/screen-chat.ts"
import type { ScreenRow } from "@sma1lboy/rove-core/types/screen-chat.ts"
import { replyText } from "../src/transcript/screen-chat.ts"
import { EMPTY, addPage } from "../src/transcript/transcript-data.ts"
import fixture from "./fixtures/codex-screens.json"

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
  expect(read("■ Usage limit reached", "  Try again tomorrow", "", "  Worked for 4s • 6:57 PM", "", "› ")?.error).toBe(
    "Usage limit reached Try again tomorrow",
  )
})

test("a stopped turn survives a reload without becoming a new prompt", () => {
  expect(addPage(EMPTY, [{ role: "system", blocks: [{ type: "interrupted" }] }], 0).entries).toMatchObject([
    { role: "system", interrupted: true },
  ])
})

const recorded = fixture as unknown as Record<keyof typeof fixture, ScreenRow[]>
const screen = (rows: ScreenRow[]) => {
  const chat = screenChatParser("codex")?.(rows)
  const parts = chat?.blocks.flatMap((block) => (block.kind === "text" ? block.parts.map((part) => part.kind) : []))
  return { working: chat?.working, parts, text: replyText(chat?.blocks ?? []) }
}
const footer = (rows: ScreenRow[], text: string): ScreenRow[] => [...rows.slice(0, -1), [{ text }]]

test("recorded Codex 0.177 turns: busy from the first second to the last, with every paragraph, bullet and code line", () => {
  expect(screen(recorded.thinking)).toEqual({ working: true, parts: [], text: "" })
  const phone = screen(recorded.phone)
  expect(phone).toMatchObject({ working: true, parts: ["para", "para", "para", "item", "item", "item"] })
  expect(phone.text).toStartWith("A busy program may show a spinner, a progress bar, or a running count")
  expect(phone.text).toEndWith("The shell prompt signals that you")
  expect(screen(recorded.scrolled)).toMatchObject({
    working: true,
    parts: ["para", "para", "para", "item", "item", "item"],
  })
  const desktop = screen(recorded.desktop)
  expect(desktop).toMatchObject({ working: true, parts: ["para", "para", "para", "item", "item", "item", "code"] })
  expect(desktop.text).toEndWith('echo "Working..."\nsleep 3\necho "Done"')
  expect(screen(recorded.done)).toEqual({ working: false, parts: [], text: "" })
})

test("a reply whose first line has scrolled away keeps streaming, and the message above it is not part of it", () => {
  const still = recorded.done.filter((row) => !row.some((run) => run.text.includes("Worked for")))
  const chat = screen(footer(still, "  ← for agents · esc to interrupt"))
  expect(chat).toMatchObject({ working: true, parts: ["para", "para", "item", "item", "item", "code"] })
  expect(chat.text).toStartWith("Some programs display")
  const asked = [[{ text: "› First", bg: "#444444" }], [], [{ text: "  second paragraph", bg: "#444444" }], []]
  expect(screen([...asked, ...recorded.phone.slice(-7)])).toMatchObject({ working: true, parts: [] })
})

test("the words 'esc to interrupt' in a message, a reply or a draft do not make an idle Codex busy", () => {
  const says = "Press · esc to interrupt"
  const box = (draft: string, ...more: string[]) => [
    "› What does esc to interrupt do?",
    "  esc to interrupt",
    "",
    "• It stops the turn (2s • esc to interrupt)",
    `  ${says}`,
    "  • Working (2s • esc to interrupt)",
    "",
    `› ${draft}`,
    ...more,
    "",
    "  model · /work",
    "  ← for agents · ? for shortcuts",
  ]
  expect(read(...box("Ask Codex"))?.working).toBe(false)
  expect(read(...box("esc to interrupt", "  esc to interrupt"))?.working).toBe(false)
  expect(read("• Done", "", "› first line", `  ${says}`)?.working).toBe(false)
})
