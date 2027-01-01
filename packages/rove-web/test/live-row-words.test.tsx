import { afterEach, beforeEach, expect, test } from "bun:test"
import { parseClaudeScreen } from "@sma1lboy/rove-core/engine/adapters/claude-code-local/screen-chat.ts"
import type { ScreenMenu, ScreenRow, ScreenRun } from "@sma1lboy/rove-core/types/screen-chat.ts"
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
const drawn = (
  rows: readonly ScreenRow[],
  running?: ToolLine,
  menu: ScreenMenu | null = null,
  saved: ToolLine[] = [],
) =>
  renderToStaticMarkup(
    <ScreenBlocks
      blocks={parseClaudeScreen([...rows, ...working]).blocks}
      details={new Map()}
      menu={menu}
      working
      running={running}
      steps={new Map([[0, { thoughts: [], tools: saved }]])}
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
  expect(counted("Reading 1 file…")).toBe("读 1 个文件")
  expect(counted("Searching for 2 patterns, reading 3 files…")).toBe("读 3 个文件")
  expect(counted("Searching for 2 patterns…")).toBe("搜 2 个关键词")
  expect(counted("Running 2 shell commands…")).toBe("运行 2 条命令")
  expect(closed(drawn([row({ text: "  Reading 1 file… (ctrl+o to expand)", fg: GREY })]))).toBe("读 1 个文件")
  expect(closed(drawn([row({ text: "⏺", fg: GREY }, " Running tests (unit) (ctrl+o to expand)")]))).toBe(
    "Running tests (unit)",
  )
})

test("a saved description names the step, and the one before does not name another kind of step", () => {
  const described = { name: "Bash", callId: "c", summary: "", input: { command: LONG, description: "找重试的地方" } }
  expect(closed(drawn([call("Bash", LONG)], described))).toBe("找重试的地方")
  expect(closed(drawn([call("Read", "a.md")], described))).toBe("读 a.md")
})

const saved = (name: string, input: unknown): ToolLine => ({ name, callId: name, summary: "", input })
const RUNNING = "Thinking for 1s, searching for 1 pattern, reading 2 files…(ctrl+o to expand"
const DONE = "Thought for 3s, searched for 1 pattern, read 2 files (ctrl+o to expand)"
const LOOP = `for f in index.html style.css; do
  echo "== ... $f ... =="
  wc -l "$f" && grep -c . "$f"
  sleep 5
done`
const FOLDER = row({ text: "  Listed 1 directory · ", fg: GREY }, { text: "1 failed", fg: "#ff6b80" })

test("a line that counts several parts reads the same while it runs and when it is done, in the page's language", () => {
  const line = (text: string) => row({ text: `  ${text}`, fg: GREY })
  const steps = [
    saved("Grep", { pattern: "retry" }),
    saved("Read", { file_path: "/w/index.html" }),
    saved("Read", { file_path: "/w/style.css" }),
  ]
  for (const language of ["zh", "en"] as const) {
    locale.set(language)
    const files = `${t("step.read")} ${t("step.files", { n: 2 })}`
    expect(closed(drawn([row({ text: "⏺", fg: GREY }, ` ${RUNNING}`)]))).toBe(files)
    expect(closed(drawn([line(RUNNING)]))).toBe(files)
    expect(closed(drawn([line(DONE)]))).toBe(files)
    expect(closed(drawn([line("Read 1 file")]))).toBe(`${t("step.read")} ${t("step.filesOne")}`)
    const named = `${t("step.read")} ${t("step.more", { first: "index.html", n: 1 })}`
    expect(closed(drawn([line(RUNNING)], undefined, null, steps))).toBe(named)
    expect(closed(drawn([line(DONE)], undefined, null, steps))).toBe(named)
    expect(closed(drawn([line("Thought for 3s")]))).toBe(t("transcript.thinking"))
  }
  expect(drawn([line(RUNNING)])).toContain('data-row-lead="running"')
  expect(drawn([line(DONE)])).not.toContain('data-row-lead="running"')
  expect(closed(drawn([line("Auto-memory is over 200 lines")]))).toBe("Auto-memory is over 200 lines")
})

const over = (command: string) => {
  const [first = "", ...rest] = `${command})`.split("\n")
  return [
    row({ text: "⏺", fg: GREY }, " ", { text: "Bash", bold: true }, `(${first}`),
    ...rest.map((line) => row(`      ${line}`)),
  ]
}
test.each([
  [LOOP, "运行 一段脚本"],
  ["for i in $(seq 20); do echo tick; sleep 1; done", "运行 一段脚本"],
  ["while read -r f; do\n  cat docs/a.md\ndone < list.txt", "读 a.md"],
  ["# don't stop here\nbun test cart.test.ts", "跑测试 cart.test.ts"],
  ["mkdir -p site/pages", "运行 mkdir -p site/pages"],
])("%s: the row says what runs, the same as when it is finished", (command, said) => {
  expect(closed(drawn(over(command)))).toBe(said)
  expect(finished("Bash", { command })).toBe(said)
  expect(words(drawn(over(command)))).toContain(words(renderToStaticMarkup(<p>{command}</p>)))
})

test("a command that only the terminal's edge broke stays one line, and a script Claude cut short is still a script", () => {
  const wide = `cat ${"docs/a-long-name.md ".repeat(5)}docs/the-last-page.md docs/next.md`
  const at = wide.lastIndexOf(" ", 110)
  const [first, second] = [wide.slice(0, at), wide.slice(at + 1)]
  const html = drawn([
    row({ text: "⏺", fg: GREY }, " ", { text: "Bash", bold: true }, `(${first}`),
    row(`      ${second})`),
  ])
  expect(words(html)).toContain(wide)
  expect(closed(drawn(over("python3 - <<'EOF'\nimport json…")))).toBe("运行 一段 Python 脚本")
})

test("a step that did not work says so quietly in its closed row, also when Claude only counts it", () => {
  for (const html of [drawn([FOLDER]), drawn([FOLDER, row(), call("Read", "a.md")])]) {
    expect(closed(html)).toMatch(/^看目录 没成功/)
    expect(html).not.toMatch(/data-row-lead="failed"|text-destructive/)
  }
  expect(closed(drawn([row({ text: "  Ran 3 shell commands · 1 failed", fg: GREY })]))).toBe("运行 3 条命令")
  expect(closed(drawn([call("Bash", "ls nowhere", "#dc5a5a")]))).toStartWith("看目录 nowhere 没成功")
  const refused = [call("Bash", "ls nowhere", "#dc5a5a"), under("Interrupted · What should Claude do instead?")]
  expect(words(drawn(refused))).not.toMatch(/失败|没成功/)
})

test("a step that asks for permission keeps its words and its closed row through the answer", () => {
  const menu = { title: "Bash command", body: ["mkdir -p site"], options: [{ label: "Yes", keys: "1" }] }
  const asked = [call("Bash", "mkdir -p site"), under("Waiting…")]
  expect(closed(drawn(asked, undefined, menu))).toStartWith("运行 mkdir -p site 还没运行，等你批准")
  expect(closed(drawn(asked))).toBe("运行 mkdir -p site")
  expect(closed(drawn([call("Bash", "mkdir -p site")]))).toBe("运行 mkdir -p site")
})

test("Claude's tips and its start-up line are no steps, a notice the person needs is", () => {
  const said = row({ text: "⏺", fg: "#ffffff" }, " Done.")
  const warned = (text: string) => row({ text: "⚠", fg: "#ffc107" }, ` ${text}`)
  for (const own of [
    under("Tip: Use /memory to view and manage Claude memory"),
    under("Session was started with bypass permissions…"),
    warned("Session was started with bypass permissions…"),
  ])
    expect(words(drawn([said, own]))).toBe("Done.")
  expect(words(drawn([said, warned("Auto-memory’s MEMORY.md is over 200 lines")]))).toContain("over 200 lines")
})

test("an error stands in the opened step, and a step that waits says that it waits for the person", () => {
  const broke = drawn([call("Bash", LONG, "#dc5a5a"), under("Error: Exit code 1")])
  expect(closed(broke)).not.toContain("Exit code")
  expect(words(broke)).toContain("Error: Exit code 1")
  expect(closed(drawn([call("Bash", LONG), under("Waiting for permission…")]))).toContain("等你批准")
})

test("a newcomer's first page and the wait after sending say nothing about worktrees", () => {
  for (const language of ["en", "zh"] as const) {
    locale.set(language)
    expect(t("firstRun.body") + t("turn.folder") + t("turn.engine")).not.toMatch(/worktree|firstRun|turn\./i)
  }
})
