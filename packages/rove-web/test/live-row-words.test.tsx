import { afterEach, beforeEach, expect, test } from "bun:test"
import { parseClaudeScreen } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/screen-chat.ts"
import type { ScreenRow, ScreenRun } from "@sma1lboy/rove-core/types/screen-chat.ts"
import { renderToStaticMarkup } from "react-dom/server"
import { locale, t } from "../src/i18n/index.ts"
import { ScreenBlocks } from "../src/transcript/screen-chat-view.tsx"
import type { ToolLine } from "../src/transcript/transcript-data.ts"
import { ToolRow } from "../src/transcript/transcript-parts.tsx"

const was = locale.get()
const realWindow = globalThis.window
beforeEach(() => {
  locale.set("zh")
  Reflect.set(globalThis, "window", { matchMedia: () => ({ matches: false }) })
})
afterEach(() => {
  locale.set(was)
  Reflect.set(globalThis, "window", realWindow)
})

const GREY = "#999999"
const row = (...runs: (string | ScreenRun)[]): ScreenRow =>
  runs.map((run) => (typeof run === "string" ? { text: run } : run))
const rule = row({ text: "─".repeat(120), fg: "#888888" })
const working = [row(), row({ text: "✻", fg: "#d77757" }, " Working… (12s)"), rule, row({ text: "❯ ", fg: GREY }), rule]
const call = (name: string, arg: string, fg = GREY) =>
  row({ text: "⏺", fg }, " ", { text: name, bold: true }, `(${arg})`)
const under = (text: string) => row({ text: `  ⎿  ${text}`, fg: GREY })

const words = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim()
const closed = (html: string) =>
  words(html.replace(/(<details(?![^>]*\sopen)[^>]*>\s*<summary[\s\S]*?<\/summary>)[\s\S]*?<\/details>/g, "$1"))
const drawn = (rows: readonly ScreenRow[], running?: ToolLine) =>
  renderToStaticMarkup(
    <ScreenBlocks
      blocks={parseClaudeScreen([...rows, ...working]).blocks}
      details={new Map()}
      menu={null}
      working
      running={running}
      onAnswer={() => {}}
    />,
  )
const finished = (name: string, input: unknown) =>
  closed(
    renderToStaticMarkup(
      <ToolRow plain tool={{ name, callId: "c", summary: "", input }} failed={false} output="done" show={{}} />,
    ),
  )

const LONG = `git ls-files; grep -rnE "retry|again" src; echo done`
test.each([
  ["Bash", LONG, "Bash", { command: LONG }],
  ["Bash", "rove api web nav http://localhost:1/", "Bash", { command: "rove api web nav http://localhost:1/" }],
  ["Read", "docs/side-panel.md", "Read", { file_path: "/w/docs/side-panel.md" }],
  ["Update", "site/index.html", "Edit", { file_path: "/w/site/index.html" }],
  ["Write", "site/index.html", "Write", { file_path: "/w/site/index.html" }],
  ["Search", 'pattern: "retry", path: "src"', "Grep", { pattern: "retry", path: "src" }],
  ["Web Search", '"bun test"', "WebSearch", { query: "bun test" }],
  ["Fetch", "https://bun.sh/docs", "WebFetch", { url: "https://bun.sh/docs" }],
  ["context7 - query-docs", "MCP)(topic: 5)", "mcp__context7__query-docs", { topic: 5 }],
])(
  "%s(%s) reads the same while it runs as when it is finished, and shows no terminal text",
  (name, arg, tool, input) => {
    const output = [under("Running…"), row("     src/a.ts:1: retry()")]
    const html = drawn([call(name, arg), ...output])
    expect(html).toContain('data-row-lead="running"')
    expect(closed(html)).toBe(finished(tool, input))
    expect(drawn([row({ text: " ", fg: GREY }, " ", { text: name, bold: true }, `(${arg})`), ...output])).toBe(html)
    expect(closed(html)).not.toMatch(/Running|\(|src\/a/)
    expect(words(html)).toContain("src/a.ts:1: retry()")
  },
)

test("a step that Claude only counts is named by the saved one, or by a short plain word, never by its own line", () => {
  const counted = (text: string, saved?: ToolLine) =>
    closed(drawn([row({ text: "⏺", fg: GREY }, ` ${text} (ctrl+o to expand)`)], saved))
  const saved = { name: "Read", callId: "c", summary: "", input: { file_path: "/w/docs/side-panel.md" } }
  expect(counted("Reading 1 file…", saved)).toBe("读 side-panel.md")
  expect(counted("Reading 1 file…")).toBe("读 文件")
  expect(counted("Searching for 2 patterns, reading 3 files…")).toBe("搜 文件")
  expect(counted("Running 2 shell commands…")).toBe("运行 一段脚本")
  expect(closed(drawn([row({ text: "  Reading 1 file… (ctrl+o to expand)", fg: GREY })]))).toBe("读 文件")
  expect(closed(drawn([row({ text: "⏺", fg: GREY }, " Running tests (unit) (ctrl+o to expand)")]))).toBe(
    "Running tests (unit)",
  )
})

test("a saved description names the step, and the one before does not name another kind of step", () => {
  const described = { name: "Bash", callId: "c", summary: "", input: { command: LONG, description: "找重试的地方" } }
  expect(closed(drawn([call("Bash", LONG)], described))).toContain("找重试的地方")
  expect(closed(drawn([call("Read", "a.md")], described))).toBe("读 a.md")
})

test("what the person has to see stays open: an error, and a step that waits", () => {
  expect(closed(drawn([call("Bash", LONG, "#dc5a5a"), under("Error: Exit code 1")]))).toContain("Error: Exit code 1")
  expect(closed(drawn([call("Bash", LONG), under("Waiting for permission…")]))).toContain("Waiting for permission…")
})

test("a newcomer's first page and the wait after sending say nothing about worktrees", () => {
  for (const language of ["en", "zh"] as const) {
    locale.set(language)
    expect(t("firstRun.body") + t("newSession.preparing")).not.toMatch(/worktree|firstRun|newSession/i)
  }
})
