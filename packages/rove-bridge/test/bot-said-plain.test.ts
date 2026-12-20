import { expect, test } from "bun:test"
import { type LineStore, type TailMessage, botSaidOf, withBotSaid } from "../src/feeds/bot-lines.ts"
import type { TaskRow } from "../src/transport/protocol.ts"

const bot = (text: string): TailMessage => ({ role: "assistant", blocks: [{ type: "text", text }] })
const user = (text: string): TailMessage => ({ role: "user", blocks: [{ type: "text", text }] })
const said = (text: string) => botSaidOf([bot(text)]).text

test("a bot's line shows the words of a Markdown reply, not its syntax", () => {
  const reply = [
    "### 改完了",
    "那个会话已经改完了。",
    "- **PR:** [#101](https://example.com/o/r/pull/101)",
    "* `fix_thing()` 已合，~~旧方案~~ 不用了",
    "> 引用里有 *斜体* 和 __粗体__",
    "1. 第一步",
    "2) 第二步",
    "- 2026 年计划",
    "| 列 | 值 |",
    "|:---|---:|",
    "| a | `x|y` |",
    "---",
    "```ts",
    "const a = **b** * 2 # not a heading",
    "```",
    "名字 | 说明",
    "--- | ---",
    "`**x**` | 保留",
    "![截图](https://example.com/a.png) 看 [文档 (beta)](https://example.com/wiki/A_(b)) 和 ***都要***",
  ].join("\n")
  expect(said(reply)).toBe(
    "改完了 那个会话已经改完了。 PR: #101 fix_thing() 已合，旧方案 不用了 引用里有 斜体 和 粗体 第一步 第二步 2026 年计划 列 值 a x|y const a = **b** * 2 # not a heading 名字 说明 **x** 保留 截图 看 文档 (beta) 和 都要",
  )
  expect(said("就是「**先摸清这个仓库的情况**」，我在跑命令")).toBe("就是「先摸清这个仓库的情况」，我在跑命令")
  expect(botSaidOf([user("看下 **这个** 吗")])).toEqual({ text: "看下 这个 吗", from: "you" })
  expect(said(`看 [文档](https://example.com/a?q=${"x".repeat(300)}) 后面还有正文`)).toBe("看 文档 后面还有正文")
  expect(said(`![图](data:image/png;base64,${"A".repeat(5000)}) 之后`)).toBe("图")
})

test("plain text with Markdown-looking symbols comes through unchanged", () => {
  for (const plain of [
    "snake_case and a_b_c stay",
    "2 * 3 * 4 = 24, 2*3*4 too",
    "账户还是 $100,000，一笔都没买",
    "match *.ts and *.js files",
    "- 5 度",
    "C:\\foo\\bar and D:\\x_y_z",
    "match *.ts,*.js and _.cache_",
    "globs src/**/*.ts and lib/**/*.js, also a/__init__/b",
    "see #101 and issue#7",
    "open https://example.com/a_b/c_d?q=1&x=(2) now",
    "~/src and ~5 min",
    "a > b, x | y",
  ])
    expect(said(plain)).toBe(plain)
  expect(said("-  5 度")).toBe("- 5 度")
  expect(said("这是**重点**内容")).toBe("这是重点内容")
})

test("lines saved before this change are cleaned once when loaded, new lines are not processed again", async () => {
  const saved = {
    OLD: { engine: "claude", session: "s1", said: { text: "改完了。 - **PR:** [#101](h…" } },
    PATH: { engine: "claude", session: "s1", said: { text: "数组 arr[0 和 src/**…" } },
    NEW: { engine: "claude", session: "s1", said: { text: "- `**b**` [x](y)" }, plain: true },
  }
  const store: LineStore = { load: () => structuredClone(saved) as never, save: () => {} }
  const row = (id: string) =>
    ({ id, connector: "bot", rowStatus: { kind: "idle", since: 1 }, engine: { id: "claude" } }) as unknown as TaskRow
  const read = withBotSaid(
    async () => ({ tasks: [row("OLD"), row("PATH"), row("NEW")], attention: [], gates: [] }),
    async () => null,
    async () => ({ id: "tab-1", sessionId: "s1" }),
    () => {},
    { store },
  )
  await read()
  const deadline = Date.now() + 2000
  let rows = (await read()).tasks
  while (rows.some((r) => !r.botSaid) && Date.now() < deadline) {
    await Bun.sleep(1)
    rows = (await read()).tasks
  }
  expect(rows.map((r) => r.botSaid?.text)).toEqual(["改完了。 PR: #101…", "数组 arr[0 和 src/**…", "- `**b**` [x](y)"])
})

test("a link to a file on this computer shows only its words, whichever way the path is written", () => {
  expect(
    said(
      "[本地完整报告](/Users/me/Documents/report.md) [a.ts](/r/src/a.ts:12) [notes](</Users/me/my notes.md>) [shot](/Users/me/live-440-after.png)",
    ),
  ).toBe("本地完整报告 a.ts notes shot")
})
