import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { pressCard, readCard } from "@sma1lboy/rove-core/engine/screen/press-card.ts"
import { cardName, menuOnScreen } from "@sma1lboy/rove-core/engine/screen/question-card.ts"
import { hostedScreenRows } from "@sma1lboy/rove-core/engine/session/hosted-screen-readiness.ts"
import type { ScreenMenu } from "@sma1lboy/rove-core/types/screen-chat.ts"
import captured from "rove-web/test/fixtures/claude-screens.json"
import { ownAnswerKeys } from "rove-web/src/transcript/live/own-answer.tsx"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { QuestionScreen, Terminal, inputBox, painted } from "./question-screen.ts"

const COLOUR = { header: "Colour", title: "Which colour?", options: ["Red", "Green", "Blue"] }
const PETS = { header: "Pets", title: "Which pets?", options: ["Cat", "Dog", "Hen"], several: true as const }
const KEY = "t1::tab-1"
const DOWN = "\x1b[B"
const permission = painted(captured["permission bash"] as never)

const read = async (terminal: Terminal, known?: string) => (await readCard(terminal, KEY, "claude", known)).id as string
const press = (terminal: Terminal, id: string, keys: string, option?: number) =>
  pressCard(terminal, KEY, "claude", { id, keys, option })

beforeEach(() => void vi.stubEnv("ROVE_HOME_DIR", mkdtempSync(`${tmpdir()}/rove-press-`)))
afterEach(() => void vi.unstubAllEnvs())

const LATE = [
  ["an option", "\r", 0],
  ["another option", `${DOWN}\r`, 1],
  ["own words", ownAnswerKeys(`${DOWN}${DOWN}${DOWN}\r`, "teal"), undefined],
  ["another tab", "\x1b[C", undefined],
  ["skip", "\x1b", undefined],
] as const

test.each(LATE)("%s pressed after the card is gone lands nowhere", async (_what, keys, option) => {
  for (const after of [new QuestionScreen([COLOUR]), new QuestionScreen([PETS]), permission, inputBox]) {
    const terminal = new Terminal(new QuestionScreen([COLOUR]))
    const id = await read(terminal)
    terminal.press("\r")
    terminal.show(after)
    expect(await press(terminal, id, keys, option)).toEqual({ pressed: false, id: null })
    expect(terminal.typed).toEqual([])
  }
})

test("a press is refused while the screen still shows a card somebody has just answered", async () => {
  const terminal = new Terminal(new QuestionScreen([COLOUR]))
  const id = await read(terminal)
  terminal.press("")
  expect((await press(terminal, id, "\r", 0)).pressed).toBe(false)
  const at = Date.now()
  expect(await read(terminal)).not.toBe(id)
  expect(Date.now() - at).toBeGreaterThan(800)
})

test("the same question after a restart nobody typed in is another card", async () => {
  const terminal = new Terminal(new QuestionScreen([COLOUR]))
  const id = await read(terminal)
  terminal.pid++
  terminal.show(new QuestionScreen([COLOUR]))
  expect((await press(terminal, id, "\r", 0)).pressed).toBe(false)
  expect(terminal.typed).toEqual([])
})

test("an emoji is as wide for the server as for the page, so both read the same words", async () => {
  const terminal = new Terminal(new QuestionScreen([{ ...COLOUR, title: "热茶 🍵\x1b[10G, 咖啡 ☕\x1b[19G?" }]))
  const rows = (await hostedScreenRows(terminal, KEY)) ?? []
  expect(rows.map((row) => row.map(({ text }) => text).join("").trim())).toContain("热茶 🍵, 咖啡 ☕?")
  const spaced = menuOnScreen("claude", rows) as ScreenMenu
  expect(cardName({ ...spaced, title: spaced.title.replace(", ", ",  ") })).toBe(cardName(spaced))
})

test("a joined emoji that one terminal draws whole and the other cuts is the same card, other words are not", async () => {
  const menu = menuOnScreen("claude", (await hostedScreenRows(new Terminal(new QuestionScreen([COLOUR])), KEY)) ?? [])
  const name = (title: string) => cardName({ ...(menu as ScreenMenu), title })
  const whole = name("👨\u200d👩\u200d👧 家庭装果汁 ❤️ 1️⃣ 🇯🇵 👍🏽")
  expect(name("👨\u200d 家庭装果汁 ❤ 1 👍")).toBe(whole)
  expect(name("👨\u200d👩\u200d👧 家庭装果汁 ❤️ 2️⃣ 🇯🇵 👍🏽")).not.toBe(whole)
  expect(name("a + b?")).not.toBe(name("a - b?"))
})

test("two questions of one set that differ only in an emoji are two cards", async () => {
  const set = [{ ...PETS, title: "How many 🍎?" }, { ...PETS, title: "How many 🍌?" }]
  const screen = new QuestionScreen(set)
  const name = async () =>
    cardName(menuOnScreen("claude", (await hostedScreenRows(new Terminal(screen), KEY)) ?? []) as ScreenMenu)
  const first = await name()
  screen.feed("\r")
  expect(await name()).toBe(first)
  screen.at = 1
  expect(await name()).not.toBe(first)
})

test("ticks follow one another at once, and each lands on its own row wherever the cursor is", async () => {
  const card = new QuestionScreen([PETS])
  const terminal = new Terminal(card)
  let id = await read(terminal)
  const at = Date.now()
  for (const [keys, option] of [
    [`${DOWN}${DOWN}\r`, 2],
    ["\r", 0],
  ] as const) {
    const done = await press(terminal, id, keys, option)
    expect(done.pressed).toBe(true)
    id = done.id as string
  }
  expect(await read(terminal, id)).toBe(id)
  expect(Date.now() - at).toBeLessThan(800)
  await press(terminal, id, "", 4)
  expect(card.answers).toEqual(["Hen + Cat"])
})

test("a card of an older terminal host can still be answered", async () => {
  const card = new QuestionScreen([COLOUR])
  const terminal = new Terminal(card)
  terminal.handAt = undefined
  terminal.inputAt = undefined
  expect((await press(terminal, await read(terminal), `${DOWN}\r`, 1)).pressed).toBe(true)
  expect(card.answers).toEqual(["Green"])
})
