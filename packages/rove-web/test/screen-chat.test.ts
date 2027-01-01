import { describe, expect, test } from "bun:test"
import { parseClaudeScreen } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/screen-chat.ts"
import type { ScreenBlock, ScreenRow, ScreenRun } from "@sma1lboy/rove-core/types/screen-chat.ts"
import { appended, freshBlocks, screenIsLive, typedBlocks } from "../src/transcript/screen-chat.ts"

const WHITE = "#ffffff"
const GREY = "#999999"
const CODE = "#b1b9f9"
const BAND = "#373737"
const row = (...runs: (string | ScreenRun)[]): ScreenRow =>
  runs.map((run) => (typeof run === "string" ? { text: run } : run))
const RULE = row({ text: "─".repeat(40), fg: "#888888" })
const PROMPT = [RULE, row({ text: "❯ ", fg: GREY }), RULE, row("  ⏵⏵ bypass permissions on")]

describe("Claude Code's screen as conversation blocks", () => {
  test("a running turn: the message, the reply, folded and open calls with their diff, and the status line, without the hints the engine hangs on them", () => {
    const chat = parseClaudeScreen([
      row({ text: "❯ ", fg: GREY, bg: BAND }, { text: "fix the greeting ", fg: WHITE, bg: BAND }),
      row({ text: "  ", bg: BAND }, { text: "in greet.py", fg: WHITE, bg: BAND }),
      row(),
      row("  ", { text: "Thought for 2s", fg: GREY }),
      row(),
      row({ text: "⏺", fg: WHITE }, " I'll read ", { text: "greet.py", fg: CODE }, " and then make the"),
      row("  change.", { text: " · summary", fg: GREY }),
      row(),
      row("  ", { text: "Read 2 files", fg: GREY }),
      row(),
      row({ text: "⏺", fg: "#4eba65" }, " ", { text: "Write", bold: true }, "(greet.py)"),
      row({ text: "  ⎿  ", fg: GREY }, "Added 1 line, removed 1 line"),
      row("     ", { text: " 1 -", fg: "#dc5a5a", bg: "#3d0100" }, { text: "print('hello')  ", bg: "#3d0100" }),
      row("     ", { text: " 1 +", fg: "#50c850", bg: "#022800" }, { text: "print(f'hello {name}')", bg: "#022800" }),
      row(),
      row("  ", { text: "Read 1 file", fg: GREY }),
      row(),
      row({ text: " ", fg: GREY }, " Running tests"),
      row({ text: "  ⎿  $ pytest", fg: GREY }),
      row(),
      row({ text: "✻", fg: "#d77757" }, " Working… (12s)"),
      row(),
      row({ text: "  ⎿  Tip: use /theme", fg: GREY }),
      row(` ╭${"─".repeat(36)}╮`),
      row(" │ Resize your terminal to show more  │"),
      row(` ╰${"─".repeat(36)}╯`),
      row("✔ Update installed".padStart(40)),
      ...PROMPT,
    ])
    expect(chat.status).toEqual({ text: "Working… (12s)", working: true })
    expect(chat.blocks).toEqual([
      { kind: "user", parts: [{ kind: "para", inline: [{ text: "fix the greeting in greet.py" }] }] },
      { kind: "note", text: "Thought for 2s" },
      {
        kind: "text",
        parts: [
          {
            kind: "para",
            inline: [{ text: "I'll read " }, { text: "greet.py", code: true }, { text: " and then make the change." }],
          },
        ],
      },
      { kind: "note", text: "Read 2 files" },
      {
        kind: "tool",
        name: "Write",
        arg: "greet.py",
        state: "ok",
        result: ["Added 1 line, removed 1 line"],
        diff: [
          { kind: "del", no: "1", text: "print('hello')" },
          { kind: "add", no: "1", text: "print(f'hello {name}')" },
        ],
      },
      { kind: "note", text: "Read 1 file" },
      { kind: "tool", name: "", arg: "Running tests", state: "running", result: ["$ pytest"], diff: [] },
    ])
  })

  test("a reply's rows: a phrase wrapped mid-code stays one phrase; lists, code and tables keep their shape", () => {
    const chat = parseClaudeScreen([
      row({ text: "⏺", fg: WHITE }, " Ran ", { text: "git ", fg: CODE }),
      row("  ", { text: "log", fg: CODE }, " twice."),
      row(),
      row("  - ", { text: "Edited:", bold: true }, " one file"),
      row("  1. second"),
      row(),
      row("  ", { text: "def", fg: "p4" }, " greet():"),
      row("      pass"),
      row(),
      row("  ┌────┬────┐"),
      row("  │ A  │ B  │"),
      row("  ├────┼────┤"),
      row("  │ 1  │ ", { text: "ok", fg: CODE }, " │"),
      row("  └────┴────┘"),
      row(),
      row("  ", { text: "▎", dim: true }, " mind the ", { text: "rate", fg: CODE }),
      row(),
      row({ text: "✻", fg: GREY }, { text: " Churned for 19s", fg: GREY }),
      row(),
      ...PROMPT,
    ])
    expect(chat.status).toEqual({ text: "Churned for 19s", working: false })
    expect(chat.blocks).toEqual([
      {
        kind: "text",
        parts: [
          { kind: "para", inline: [{ text: "Ran " }, { text: "git log", code: true }, { text: " twice." }] },
          { kind: "item", marker: "-", depth: 0, inline: [{ text: "Edited:", bold: true }, { text: " one file" }] },
          { kind: "item", marker: "1.", depth: 0, inline: [{ text: "second" }] },
          { kind: "code", lines: ["def greet():", "    pass"] },
          {
            kind: "table",
            rows: [
              [[{ text: "A" }], [{ text: "B" }]],
              [[{ text: "1" }], [{ text: "ok", code: true }]],
            ],
          },
          { kind: "quote", inline: [{ text: "mind the " }, { text: "rate", code: true }] },
        ],
      },
    ])
  })

  test("a reply that started above the screen is marked as cut; the engine's own rows end the conversation", () => {
    const chat = parseClaudeScreen([
      row("  the end of a long reply."),
      row(),
      row({ text: "⏺", fg: WHITE }, " Done."),
      row("◐ medium".padStart(40)),
      ...PROMPT,
    ])
    expect(chat.blocks).toEqual([
      { kind: "text", partial: true, parts: [{ kind: "para", inline: [{ text: "the end of a long reply." }] }] },
      { kind: "text", parts: [{ kind: "para", inline: [{ text: "Done." }] }] },
    ])
  })

  test("a call's file lines: a diff keeps its context rows, a new file is listed by number, a result cut off above is dropped", () => {
    const chat = parseClaudeScreen([
      row({ text: "  ⎿  ", fg: GREY }, "Wrote 2 lines to cut.ts"),
      row("     ", { text: " 1 ", dim: true }, "export {}"),
      row(),
      row({ text: "⏺", fg: "#4eba65" }, " ", { text: "Update", bold: true }, "(a.ts)"),
      row({ text: "  ⎿  ", fg: GREY }, "Added 1 line"),
      row("     ", { text: " 1 ", dim: true }, " const a = 1"),
      row("     ", { text: " 2 +", fg: "#50c850", bg: "#022800" }, { text: "const b = 2", bg: "#022800" }),
      row(),
      row("  ", { text: "Ran 1 shell command · ", fg: GREY }, { text: "1 failed", fg: "#ff6b80" }),
      row(),
      row({ text: "⏺", fg: "#4eba65" }, " ", { text: "Write", bold: true }, "(b.ts)", {
        text: " Jump to bottom ",
        bg: BAND,
      }),
      row({ text: "  ⎿  ", fg: GREY }, "Wrote 2 lines to b.ts"),
      row("     ", { text: " 1 ", dim: true }, "if (a) {"),
      row("     ", { text: " 2 ", dim: true }, "  b()"),
      row(),
      ...PROMPT,
    ])
    expect(chat.blocks).toEqual([
      {
        kind: "tool",
        name: "Update",
        arg: "a.ts",
        state: "ok",
        result: ["Added 1 line"],
        diff: [
          { kind: "ctx", no: "1", text: "const a = 1" },
          { kind: "add", no: "2", text: "const b = 2" },
        ],
      },
      { kind: "note", text: "Ran 1 shell command · 1 failed" },
      {
        kind: "tool",
        name: "Write",
        arg: "b.ts",
        state: "ok",
        result: ["Wrote 2 lines to b.ts"],
        diff: [
          { kind: "ctx", no: "1", text: "if (a) {" },
          { kind: "ctx", no: "2", text: "  b()" },
        ],
      },
    ])
  })
})

describe("a choice Claude Code is waiting on", () => {
  const PICK = "#b1b9f9"
  test("a numbered question: its options with their details, and the keys that pick each from the cursor", () => {
    const chat = parseClaudeScreen([
      row({ text: "⏺", fg: WHITE }, " One question."),
      row(),
      RULE,
      row({ text: " ☐ Colour ", bg: PICK }),
      row(),
      row({ text: "Which colour?", bold: true }),
      row(),
      row("  ", { text: "1.", fg: GREY }, " Red"),
      row("     ", { text: "Warm.", fg: GREY }),
      row({ text: "❯", fg: PICK }, " ", { text: "2.", fg: GREY }, " ", { text: "Green", fg: PICK }),
      row("     ", { text: "Calm and", fg: GREY }),
      row("     ", { text: "fresh.", fg: GREY }),
      RULE,
      row("  3. Chat about this"),
      row(),
      row({ text: "Enter to select", fg: GREY }),
    ])
    expect(chat.blocks).toEqual([{ kind: "text", parts: [{ kind: "para", inline: [{ text: "One question." }] }] }])
    expect(chat.menu).toEqual({
      title: "Which colour?",
      body: [],
      options: [
        { label: "Red", detail: "Warm.", keys: "\x1b[A\r" },
        { label: "Green", detail: "Calm and fresh.", keys: "\r", current: true },
        { label: "Chat about this", keys: "\x1b[B\r" },
      ],
    })
  })

  test("an unnumbered confirmation is a menu too; the prompt's own ❯ is not", () => {
    const chat = parseClaudeScreen([
      RULE,
      row("  ", { text: "Trust this folder?", bold: true }),
      row(),
      row("  ", { text: "❯", fg: PICK }, " ", { text: "No, exit", fg: PICK }),
      row("    Yes, I trust this folder"),
      row(),
      row({ text: "  Enter to confirm", fg: GREY }),
    ])
    expect(chat.menu).toEqual({
      title: "Trust this folder?",
      body: [],
      options: [
        { label: "No, exit", keys: "\r", current: true },
        { label: "Yes, I trust this folder", keys: "\x1b[B\r" },
      ],
    })
    expect(parseClaudeScreen([row({ text: "⏺", fg: WHITE }, " Done."), row(), ...PROMPT]).menu).toBeNull()
  })
})

describe("the choices the engine's source defines, as recorded from 2.1.333", () => {
  const PICK = "#b1b9f9"
  const DASH = row({ text: "╌".repeat(40), fg: "#505050" })

  test("a permission prompt says what will run, and an option's grey aside is its detail", () => {
    const { menu } = parseClaudeScreen([
      row({ text: "─".repeat(40), fg: PICK }),
      row(" ", { text: "Bash command", bold: true, fg: PICK }),
      row(" ", { text: "Tip: auto mode handles these prompts", bold: true }),
      row(" ", { text: "Remove notes.md", fg: GREY }),
      DASH,
      row(" rm notes.md"),
      DASH,
      row(" Do you want to proceed?"),
      row(" ", { text: "❯", fg: PICK }, " ", { text: "1. ", fg: GREY }, { text: "Yes", fg: PICK }),
      row("   ", { text: "2. ", fg: GREY }, "Yes, and switch to auto mode", {
        text: " · handles these for you",
        fg: GREY,
      }),
      row("   ", { text: "3. ", fg: GREY }, "No"),
      row(),
      row(" ", { text: "Esc to cancel · Tab to amend", fg: GREY }),
    ])
    expect(menu).toEqual({
      title: "Bash command",
      body: ["Remove notes.md", "rm notes.md", "Do you want to proceed?"],
      options: [
        { label: "Yes", keys: "\r", current: true },
        { label: "Yes, and switch to auto mode", detail: "handles these for you", keys: "\x1b[B\r" },
        { label: "No", keys: "\x1b[B\x1b[B\r" },
      ],
    })
  })

  test("a multi-choice question: each option's tick, and Submit as a row of its own even under the cursor", () => {
    const { menu } = parseClaudeScreen([
      RULE,
      row({ text: "← ", fg: GREY }, { text: " ☒ Languages ", fg: "#000000", bg: PICK }, " ✔ Submit  →"),
      row(),
      row({ text: "Which languages?", bold: true, fg: WHITE }),
      row(),
      row("  ", { text: "1.", fg: GREY }, " ", { text: "[✔]", fg: "#4eba65" }, " TypeScript"),
      row("         ", { text: "Typed JavaScript.", fg: GREY }),
      row("  ", { text: "2.", fg: GREY }, " [ ] Go"),
      row({ text: "❯", fg: PICK }, "    ", { text: "Submit", bold: true, fg: PICK }),
      RULE,
      row("  3. Chat about this"),
    ])
    expect(menu).toEqual({
      title: "Which languages?",
      tabs: [
        { label: "Languages", keys: "", current: true, done: true },
        { label: "Submit", keys: "\x1b[C" },
      ],
      body: [],
      options: [
        { label: "TypeScript", detail: "Typed JavaScript.", checked: true, keys: "\x1b[A\x1b[A\r" },
        { label: "Go", checked: false, keys: "\x1b[A\r" },
        { label: "Submit", keys: "\r", current: true },
        { label: "Chat about this", keys: "\x1b[B\r" },
      ],
    })
  })
})

describe("the engine's own notices", () => {
  test("a notice set against the right edge between reply rows is not part of the reply", () => {
    const chat = parseClaudeScreen([
      row({ text: "⏺", fg: WHITE }, " Owls hunt at night."),
      row("✔ Update installed".padStart(40)),
      row(),
      ...PROMPT,
    ])
    expect(chat.blocks).toEqual([
      { kind: "text", parts: [{ kind: "para", inline: [{ text: "Owls hunt at night." }] }] },
    ])
  })
})

describe("a message sent while the turn runs", () => {
  test("is marked as queued, and the engine's send-now hint is not part of it", () => {
    const chat = parseClaudeScreen([
      row({ text: "⏺", fg: WHITE }, " Working on it."),
      row(),
      row({ text: "❯ ", fg: GREY, bg: BAND }, { text: "first", fg: WHITE, bg: BAND }),
      row(),
      row({ text: "❯ ", fg: GREY, bg: BAND }, { text: "one more thing", fg: WHITE, bg: BAND }),
      row("  ", { text: "ctrl+x ctrl+s to send now", fg: GREY }),
      row(),
      row({ text: "✻", fg: "#d77757" }, " Forging… (13m 2s)"),
      row(),
      ...PROMPT,
    ])
    expect(chat.blocks).toEqual([
      { kind: "text", parts: [{ kind: "para", inline: [{ text: "Working on it." }] }] },
      { kind: "user", queued: true, parts: [{ kind: "para", inline: [{ text: "first" }] }] },
      { kind: "user", queued: true, parts: [{ kind: "para", inline: [{ text: "one more thing" }] }] },
    ])
  })
})

describe("Claude Code on other systems and themes", () => {
  test("the dot is ● outside macOS, and an ANSI theme's quiet ink is a palette colour", () => {
    const chat = parseClaudeScreen([
      row({ text: "❯ ", fg: "p7", bg: "p8" }, { text: "! ls", bg: "p8" }),
      row(),
      row("  ", { text: "Read 1 file", fg: "p7" }),
      row(),
      row({ text: "●", fg: "p15" }, " Done."),
      row({ text: "  ⎿  API Error: 529 Overloaded", fg: "p9" }),
      row(),
      row({ text: "●", fg: "p10" }, " ", { text: "Bash", bold: true }, "(ls)"),
      row(),
      row({ text: "─".repeat(40), fg: "p7" }),
      row({ text: "❯ ", fg: "p7" }),
      row({ text: "─".repeat(40), fg: "p7" }),
    ])
    expect(chat.blocks).toEqual([
      { kind: "user", parts: [{ kind: "para", inline: [{ text: "! ls" }] }] },
      { kind: "note", text: "Read 1 file" },
      { kind: "text", parts: [{ kind: "para", inline: [{ text: "Done." }] }] },
      { kind: "note", text: "API Error: 529 Overloaded" },
      { kind: "tool", name: "Bash", arg: "ls", state: "ok", result: [], diff: [] },
    ])
  })
})

describe("Claude Code outside fullscreen mode", () => {
  test("lines hung under a call stay its result, its own notes and key hints are dropped, and a finished turn leaves no call running", () => {
    const chat = parseClaudeScreen([
      row("  ", { text: "Read 1 file (ctrl+o to expand)", fg: GREY }),
      row(),
      row({ text: "⏺", fg: "#4eba65" }, " ", { text: "Bash", bold: true }, "(ls)"),
      row({ text: " ", fg: GREY }, { text: " ⎿  a.txt", fg: GREY }),
      row({ text: " ", fg: GREY }, { text: " ⎿  Allowed by auto mode", fg: GREY }),
      row(),
      row({ text: "⏺", fg: GREY }, " Answered a question"),
      row(),
      row({ text: "✻", fg: GREY }, { text: " Worked for 2s", fg: GREY }),
      row(),
      ...PROMPT,
    ])
    expect(chat.blocks).toEqual([
      { kind: "note", text: "Read 1 file" },
      { kind: "tool", name: "Bash", arg: "ls", state: "ok", result: ["a.txt"], diff: [] },
      { kind: "tool", name: "", arg: "Answered a question", state: "ok", result: [], diff: [] },
    ])
  })
})

describe("the typing effect", () => {
  const para = (text: string): ScreenBlock => ({ kind: "text", parts: [{ kind: "para", inline: [{ text }] }] })
  const tool: ScreenBlock = { kind: "tool", name: "Bash", arg: "ls", state: "running", result: [], diff: [] }

  test("what was added is told apart from what scrolled away at the top", () => {
    const before = "The sea is salty because rivers carry dissolved minerals down to it."
    expect(appended(before, `${before} Evaporation`)).toBe(12)
    expect(appended(before, `${before.slice(30)} Evaporation leaves`)).toBe(19)
    expect(appended(before, "Something else entirely.")).toBe(0)
  })

  test("the untyped end of a reply is held back to a whole word, with whatever follows it", () => {
    const blocks = [para("Hello "), para("there, world"), tool]
    expect(typedBlocks(blocks, 0)).toBe(blocks)
    expect(typedBlocks(blocks, 3)).toEqual([para("Hello "), para("there, ")])
    expect(typedBlocks(blocks, 7)).toEqual([para("Hello ")])
    expect(typedBlocks([para("你好世界")], 2)).toEqual([para("你好")])
  })

  test("a step stays while the next reply has not shown its first letter", () => {
    const step = { kind: "tool", name: "Read", arg: "a.ts", state: "ok", result: [], diff: [] } as const
    const all = [para("First I read it."), step, para("Then I change it.")]
    expect(typedBlocks(all, "Then I change it.".length)).toEqual(all.slice(0, 2))
    expect(typedBlocks([...all, step], 3)).toEqual([para("First I read it."), step, para("Then I change ")])
  })

  test("the words just typed are marked, from a word's start, so only they fade in", () => {
    const marked = freshBlocks([para("Hello there, world"), tool], 3)
    expect(marked as unknown).toEqual([
      { kind: "text", parts: [{ kind: "para", inline: [{ text: "Hello there, " }, { text: "world", fresh: true }] }] },
      tool,
    ])
  })

  test("a turn is in progress while the engine works, waits on a choice, or holds a queued message", () => {
    const base = { blocks: [], status: null, menu: null, working: false }
    expect(screenIsLive(base)).toBe(false)
    expect(screenIsLive({ ...base, working: true })).toBe(true)
    expect(screenIsLive({ ...base, menu: { title: "", body: [], options: [] } })).toBe(true)
  })

  test("a reply streaming with no status line on screen is still working: the footer says it can be interrupted", () => {
    const streaming = parseClaudeScreen([
      row({ text: "⏺", fg: WHITE }, " Windmills turn the movement of air into"),
      RULE,
      row({ text: "❯ ", fg: GREY }),
      RULE,
      row("  ⏵⏵ bypass permissions on (shift+tab to cycle) · esc to interrupt"),
    ])
    expect(streaming.working).toBe(true)
    const narrow = parseClaudeScreen([
      RULE,
      row({ text: "❯ ", fg: GREY }),
      RULE,
      row("  ⏵⏵ bypass permissions on · esc to interr…"),
    ])
    expect(narrow.working).toBe(true)
    const narrower = parseClaudeScreen([
      RULE,
      row({ text: "❯ ", fg: GREY }),
      RULE,
      row("  ⏵⏵ bypass permissions on (shift+tab to cycle) · esc t…"),
    ])
    expect(narrower.working).toBe(true)
    expect(parseClaudeScreen([row({ text: "⏺", fg: WHITE }, " Done."), row(), ...PROMPT]).working).toBe(false)
  })
})

test("the footer says which permission mode Claude is in", () => {
  const done = [row({ text: "⏺", fg: WHITE }, " Done."), row()]
  const foot = (text: string) => [RULE, row({ text: "❯ ", fg: GREY }), RULE, row(text)]
  expect(parseClaudeScreen([...done, ...PROMPT]).mode).toBe("bypass")
  expect(parseClaudeScreen([...done, ...foot("  ⏸ plan mode on (shift+tab to cycle)")]).mode).toBe("plan")
  expect(parseClaudeScreen([...done, ...foot("  ⏵⏵ accept edits on (shift+tab to cycle)")]).mode).toBe("acceptEdits")
  expect(parseClaudeScreen([...done, ...foot("  ? for shortcuts")]).mode).toBe("ask")
})

test("text left in Claude's input box is reported, its placeholder is not", () => {
  const done = [row({ text: "⏺", fg: WHITE }, " Done."), row()]
  const box = (...lines: Parameters<typeof row>[]) => [
    RULE,
    ...lines.map((line) => row(...line)),
    RULE,
    row("  ⏵⏵ bypass permissions on"),
  ]
  expect(parseClaudeScreen([...done, ...PROMPT]).draft).toBeUndefined()
  expect(
    parseClaudeScreen([
      ...done,
      ...box([
        { text: "❯ ", fg: GREY },
        { text: "Press up to edit queued messages", dim: true },
      ]),
    ]).draft,
  ).toBeUndefined()
  expect(
    parseClaudeScreen([
      ...done,
      ...box(
        [
          { text: "❯ ", fg: GREY },
          { text: "write about tides", fg: WHITE },
        ],
        ["  second line"],
      ),
    ]).draft,
  ).toBe("write about tides\nsecond line")
})
