import { describe, expect, test } from "bun:test"
import { parseClaudeScreen } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/screen-chat.ts"
import { ownAnswerKeys } from "@sma1lboy/rove-core/engine/screen/question-card.ts"
import type { ScreenRow } from "@sma1lboy/rove-core/types/screen-chat.ts"
import { askAnswered, screenBrief } from "../src/transcript/live/step-brief.ts"
import captured from "./fixtures/claude-screens.json"

type Name = keyof typeof captured
const screen = (name: Name): ScreenRow[] =>
  (captured[name] as string[][][]).map((row) =>
    row.map(([text = "", fg, bg, style]) => ({
      text,
      ...(fg ? { fg } : {}),
      ...(bg ? { bg } : {}),
      ...(style === "b" ? { bold: true as const } : style === "d" ? { dim: true as const } : {}),
    })),
  )
const read = (name: Name) => parseClaudeScreen(screen(name))
const DOWN = "\x1b[B"

describe("real screens of Claude Code 2.1.358 with nothing to answer", () => {
  test.each(["notice 60", "notice 100", "notice 200", "notice 100 truecolor"] as const)(
    "%s columns: a startup notice above a long message is one line, and the message stays a message",
    (name) => {
      const chat = read(name)
      expect(chat.menu).toBeNull()
      expect(chat.working).toBe(true)
      expect(chat.status?.text).toContain("…")
      expect(chat.blocks.map((block) => block.kind)).toEqual(["note", "user", "tool"])
      expect(chat.blocks[0]).toEqual({
        kind: "note",
        text: "Auto-memory’s MEMORY.md is over 200 lines · the end won’t load · ask Claude to move detail to topic files",
      })
    },
  )

  test("a usage limit with the input box still open is two lines, not a card", () => {
    const chat = read("usage limit reached")
    expect(chat.menu).toBeNull()
    expect(chat.blocks.slice(1).map((block) => block.kind)).toEqual(["note", "note"])
  })

  test("a coloured ❯ in a command's output is not a menu while the input box is open", () => {
    const rule: ScreenRow = [{ text: "─".repeat(40), fg: "p244" }]
    const { menu } = parseClaudeScreen([
      [{ text: "⏺", fg: "p71" }, { text: " " }, { text: "Bash", bold: true }, { text: "(bun test)" }],
      [{ text: "     " }, { text: "❯", fg: "p3" }, { text: " cart.test.ts" }],
      [{ text: "       totals" }],
      [],
      rule,
      [{ text: "❯ ", fg: "p248" }],
      rule,
      [{ text: "  ⏵⏵ auto mode on · esc to interrupt" }],
    ])
    expect(menu).toBeNull()
  })
})

test("an answered question is a finished step with the picked answers, whatever colour its dot has", () => {
  const rule: ScreenRow = [{ text: "─".repeat(40), fg: "p244" }]
  const { blocks, mode } = parseClaudeScreen([
    [{ text: "⏺", fg: "p248" }, { text: " Answered Claude's questions:" }],
    [{ text: "  ⎿  · 卖完的菜怎么显示？ → 变灰" }],
    [{ text: "     · How large? → Small (Recommended)" }],
    [],
    [{ text: "✳ Perusing… (4s · ↓ 162 tokens)", fg: "p174" }],
    [],
    rule,
    [{ text: "❯ ", fg: "p248" }],
    rule,
    [{ text: "  ⏵⏵ bypass permissions on (shift+tab to cycle) · esc to interrupt" }],
  ])
  expect(blocks).toMatchObject([{ kind: "tool", state: "ok", answers: ["变灰", "Small (Recommended)"] }])
  expect(mode).toBe("bypass")
  expect(askAnswered(null, blocks)).toBe(true)
  expect(askAnswered({ title: "The next question" }, blocks)).toBe(false)
  expect(askAnswered(null, [])).toBe(false)
  const step = blocks[0]
  if (step?.kind !== "tool") throw new Error("no step")
  expect(screenBrief(step, () => undefined)).toMatchObject({ name: "Your answer", summary: "变灰 · Small" })
})

test("an open question hides the permission mode, so none is claimed", () => {
  expect(read("question").mode).toBeUndefined()
  expect(read("question tabs").mode).toBeUndefined()
})

test("only the engine's own question card counts as a question", () => {
  const questions = (Object.keys(captured) as Name[]).filter((name) => read(name).menu?.question)
  expect(questions).toEqual([
    "question",
    "question multi",
    "question submit",
    "question tabs",
    "question tabs narrow",
    "question review",
    "question long",
  ])
})

test("own words go to the card's text row in one write", () => {
  const { menu } = read("question tabs")
  expect(menu && ownAnswerKeys(menu, "Zig\nand C")).toBe("\x1b[B\x1b[B\x1b[200~Zig\nand C\x1b[201~\r")
})

describe("real screens of Claude Code 2.1.358 that wait for a choice", () => {
  const labels = (name: Name) => read(name).menu?.options.map((option) => option.label)

  test.each([
    ["trust", "Trust this folder?", ["No, exit", "Yes, I trust this folder"]],
    ["question", "Which colour?", ["Red", "Green", "Blue", "Type something else"]],
    ["question multi", "Which pets?", ["Cat", "Dog", "Type something else", "Next"]],
    ["question submit", "Submit", ["Submit answers", "Cancel"]],
    [
      "question long",
      "Should the monthly invoice export include archived invoices as well as the ones that are still open, or only the open ones?",
      ["Both", "Only open", "Type something else"],
    ],
    [
      "plan",
      "Would you like to proceed?",
      ["Yes, and use auto mode", "Yes, manually approve edits", "Tell Claude what to change"],
    ],
    [
      "usage limit",
      "What do you want to do?",
      ["Stop and wait for limit to reset", "Don’t continue automatically", "Upgrade your plan"],
    ],
    [
      "mcp server",
      "New MCP server found in this project: demo",
      [
        "Use this MCP server",
        "Use this and all future MCP servers in this project",
        "Continue without using this MCP server",
      ],
    ],
  ] as const)("%s", (name, title, options) => {
    expect(read(name).menu?.title).toBe(title)
    expect(labels(name)).toEqual([...options])
  })

  test("an option that wraps on a narrow terminal is one option, and the keys of those after it still land on them", () => {
    expect(read("permission edit").menu?.options).toEqual([
      { label: "Yes", keys: "\r", current: true },
      {
        label:
          "Yes, and switch to accept edits (auto-approve file edits and common file commands) for this session (shift+tab)",
        keys: `${DOWN}\r`,
      },
      { label: "No", keys: `${DOWN}${DOWN}\r` },
    ])
    expect(read("permission bash").menu?.options.map((option) => [option.label, option.detail])).toEqual([
      ["Yes", undefined],
      ["Yes, and always allow access to /private/tmp/rove-cap/proj from this project", undefined],
      ["Yes, and switch to auto mode", "auto mode handles these prompts for you"],
      ["No", undefined],
    ])
    expect(read("login").menu?.options).toHaveLength(3)
    expect(read("model").menu?.title).toBe("Select model")
    expect(read("model").menu?.options).toHaveLength(5)
  })

  test("/resume lists one option per session, with when and where under its name", () => {
    const options = read("resume").menu?.options
    expect(options).toHaveLength(6)
    expect(options?.[0]).toMatchObject({ detail: "44 seconds ago · main · 198.8KB", keys: "\r", current: true })
    expect(options?.[1]).toMatchObject({ label: "Rove peer task API messaging", keys: `${DOWN}\r` })
  })

  test("/theme keeps the option above the one in use", () => {
    const menu = read("theme").menu
    expect(menu?.title).toBe("Theme")
    expect(menu?.options.slice(0, 2)).toEqual([
      { label: "Auto (match terminal)", keys: "\x1b[A\r" },
      { label: "✔ Dark mode", keys: "\r", current: true },
    ])
    expect(menu?.options).toHaveLength(8)
  })

  const RIGHT = "\x1b[C"
  const LEFT = "\x1b[D"
  const names = ["Docs site", "Languages", "Test runner", "Name", "Submit"]

  test("several questions are tabs: which is open, which are answered, and the keys to each", () => {
    const menu = read("question tabs").menu
    expect(menu?.body).toEqual([])
    expect(menu?.tabs).toEqual([
      { label: "Docs site", done: true, keys: LEFT },
      { label: "Languages", current: true, done: true, keys: "" },
      { label: "Test runner", keys: RIGHT },
      { label: "Name", keys: RIGHT.repeat(2) },
      { label: "Submit", keys: RIGHT.repeat(3) },
    ])
  })

  test("a tab row over two lines is one row; from the free-text option, where arrows move in the text, the keys go up first", () => {
    const tabs = read("question tabs narrow").menu?.tabs
    expect(tabs?.map((tab) => tab.label)).toEqual(names)
    expect(tabs?.map((tab) => tab.keys)).toEqual([
      `\x1b[A\x1b[A${LEFT}`,
      "",
      ...[1, 2, 3].map((n) => `\x1b[A\x1b[A${RIGHT.repeat(n)}`),
    ])
  })

  test("the last tab lists the answers above Submit", () => {
    const menu = read("question review").menu
    expect(menu?.tabs?.map((tab) => tab.label)).toEqual(names)
    expect(menu?.tabs?.at(-1)?.current).toBe(true)
    expect(menu?.body).toHaveLength(4)
    expect(menu?.body[0]).toBe("Docs site:    In the repo")
  })
})
