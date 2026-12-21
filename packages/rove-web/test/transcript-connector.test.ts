import { expect, test } from "bun:test"
import type { HeadlessLive } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { sentLine } from "@sma1lboy/rove-core/lib/pure/connector-sent.ts"
import { liveQuiet, unsettled } from "../src/transcript/headless-live.ts"
import { EMPTY, addPage, entryCopyText, visibleEntries } from "../src/transcript/transcript-data.ts"

test("a message that came through a connector is a user entry holding what the person wrote and who they are", () => {
  const via = { connector: "weixin", owner: false, sender: "wang", text: "在吗" } as const
  const { entries } = addPage(
    EMPTY,
    [
      { role: "user", timestamp: "t1", blocks: [{ type: "text", text: "[WeChat from wang] 在吗" }], via },
      { role: "user", timestamp: "t2", blocks: [{ type: "text", text: "[ROVE PEER] from task 01X (skill)\n\nhi" }] },
    ],
    0,
  )
  expect(entries[0]).toMatchObject({ role: "user", text: "在吗", via })
  expect(entries[1]).toMatchObject({ role: "system", notice: { rove: "peer" } })
})

test("a connector reply shows what the send command reports it delivered, and only once it finished without failing", () => {
  const sh = (callId: string, command: string) => ({
    role: "assistant" as const,
    timestamp: "t1",
    blocks: [{ type: "tool_call" as const, callId, name: "Bash", input: { command } }],
  })
  const out = (callId: string, output: string, isError = false) => ({
    role: "user" as const,
    timestamp: "t2",
    blocks: [{ type: "tool_result" as const, callId, output, isError }],
  })
  const tx = addPage(
    EMPTY,
    [
      sh("expand", 'rove weixin send "今天是星期$(date +%u)"'),
      out("expand", `${sentLine({ connector: "weixin", text: "今天是星期二" })}\n`),
      sh("file", "rove weixin send --file report.md --attach /tmp/a.png"),
      out("file", sentLine({ connector: "weixin", text: "周报", files: ["/tmp/a.png"] })),
      sh("running", 'rove weixin send "稍后"'),
      sh("background", 'sleep 40 && rove weixin send "晚点"'),
      out("background", "Command running in background with ID: b1"),
      sh("failed", 'rove weixin send "失败"'),
      out("failed", "not sent: window closed", true),
      sh("old", 'rove weixin send "PR 已合并。\\n剩一个 \\"flaky\\" 测试"'),
      out("old", "Sent."),
      sh(
        "lark",
        "lark-cli im +messages-reply --as bot --message-id om_1 --markdown \"$(cat <<'EOF'\n合了，**#12**\nEOF\n)\"",
      ),
      out("lark", '{"ok":true}'),
      sh("larkShell", 'lark-cli im +messages-reply --as bot --message-id om_2 --text "今天 $(date)"'),
      out("larkShell", '{"ok":true}'),
    ],
    0,
  )
  const replies = Object.fromEntries(
    tx.entries.flatMap((entry) => entry.tools.map((tool) => [tool.callId, tool.reply ?? null])),
  )
  expect(replies).toEqual({
    expand: { connector: "weixin", text: "今天是星期二" },
    file: { connector: "weixin", text: "周报", files: ["/tmp/a.png"] },
    running: null,
    background: null,
    failed: null,
    old: { connector: "weixin", text: 'PR 已合并。\n剩一个 "flaky" 测试' },
    lark: { connector: "lark", text: "合了，**#12**" },
    larkShell: null,
  })
  const later = addPage(tx, [out("running", sentLine({ connector: "weixin", text: "稍后" }))], 100)
  expect(later.entries.flatMap((e) => e.tools).find((t) => t.callId === "running")?.reply?.text).toBe("稍后")
})

test("a quiet turn or verbatim echo after a connector send leaves one reply in the chat, while failures and extra notes stay", () => {
  const ask = (text: string) => ({
    role: "user" as const,
    timestamp: "t0",
    blocks: [{ type: "text" as const, text }],
    via: { connector: "weixin" as const, owner: true, text },
  })
  const tx = addPage(
    EMPTY,
    [
      ask("在吗"),
      {
        role: "assistant",
        timestamp: "t1",
        blocks: [{ type: "tool_call", callId: "c1", name: "Bash", input: { command: 'rove weixin send "我在"' } }],
      },
      { role: "user", timestamp: "t1", blocks: [{ type: "tool_result", callId: "c1", output: "Sent." }] },
      { role: "assistant", timestamp: "t2", blocks: [{ type: "text", text: "[quiet]" }] },
      {
        role: "assistant",
        timestamp: "t3",
        blocks: [
          { type: "text", text: "[quiet]" },
          { type: "tool_call", callId: "c2", name: "Bash", input: { command: 'rove weixin send "合了"' } },
        ],
      },
      { role: "user", timestamp: "t3", blocks: [{ type: "tool_result", callId: "c2", output: "Sent." }] },
      { role: "assistant", timestamp: "t4", blocks: [{ type: "text", text: "合了" }] },
      ask("失败呢"),
      {
        role: "assistant",
        timestamp: "t5",
        blocks: [{ type: "tool_call", callId: "c3", name: "Bash", input: { command: 'rove weixin send "失败测试"' } }],
      },
      {
        role: "user",
        timestamp: "t5",
        blocks: [{ type: "tool_result", callId: "c3", output: "window closed", isError: true }],
      },
      { role: "assistant", timestamp: "t6", blocks: [{ type: "text", text: "失败测试" }] },
      ask("还有吗"),
      {
        role: "assistant",
        timestamp: "t7",
        blocks: [{ type: "tool_call", callId: "c4", name: "Bash", input: { command: 'rove weixin send "简短回复"' } }],
      },
      { role: "user", timestamp: "t7", blocks: [{ type: "tool_result", callId: "c4", output: "Sent." }] },
      { role: "assistant", timestamp: "t8", blocks: [{ type: "text", text: "详细日志在这里" }] },
    ],
    0,
  )
  const visible = visibleEntries(tx)
  expect(visible.map((e) => [e.role, e.text, e.tools.map((t) => t.reply?.text ?? t.name)])).toEqual([
    ["user", "在吗", []],
    ["assistant", "", ["我在"]],
    ["assistant", "", ["合了"]],
    ["user", "失败呢", []],
    ["assistant", "", ["Bash"]],
    ["assistant", "失败测试", []],
    ["user", "还有吗", []],
    ["assistant", "", ["简短回复"]],
    ["assistant", "详细日志在这里", []],
  ])
  expect(entryCopyText(visible[1]!, tx.failed)).toBe("我在")
})

test("a quiet closing token never stays stuck or flashes in live headless state", () => {
  const base: HeadlessLive = {
    pid: 1,
    engine: "claude",
    working: false,
    compacting: false,
    mode: null,
    modes: [],
    text: "",
    settled: "[quiet]",
    tool: null,
    ask: null,
    model: null,
  }
  expect(unsettled(base, [])).toBe("")
  expect(liveQuiet("[quiet]")).toBe(true)
  expect(liveQuiet("[qui", true)).toBe(true)
  expect(liveQuiet("[qui", false)).toBe(false)
  expect(liveQuiet("[Note] detail", true)).toBe(false)
  expect(liveQuiet("[quiet] send failed", true)).toBe(false)
})

test("a check-in that ends quiet leaves nothing in the chat, its tool calls included; one that speaks shows", () => {
  const tool = (id: string) => ({ type: "tool_call", callId: id, name: "Bash", input: { command: "rove api gates" } })
  const page = [
    { role: "user", timestamp: "2026-12-08T10:00:00Z", blocks: [{ type: "text", text: "hello" }] },
    { role: "assistant", timestamp: "2026-12-08T10:00:01Z", blocks: [{ type: "text", text: "hi there" }] },
    { role: "user", timestamp: "2026-12-08T12:00:00Z", blocks: [{ type: "text", text: "[check-in] look around" }] },
    { role: "assistant", timestamp: "2026-12-08T12:00:01Z", blocks: [tool("c1")] },
    {
      role: "user",
      timestamp: "2026-12-08T12:00:02Z",
      blocks: [{ type: "tool_result", callId: "c1", output: "none" }],
    },
    { role: "assistant", timestamp: "2026-12-08T12:00:03Z", blocks: [{ type: "text", text: "[quiet]" }] },
    { role: "user", timestamp: "2026-12-08T14:00:00Z", blocks: [{ type: "text", text: "[check-in] look around" }] },
    { role: "assistant", timestamp: "2026-12-08T14:00:01Z", blocks: [tool("c2")] },
    { role: "assistant", timestamp: "2026-12-08T14:00:02Z", blocks: [{ type: "text", text: "PR #12 waits on you" }] },
  ]
  const visible = visibleEntries(addPage(EMPTY, page, 0))
  expect(visible.map((e) => e.text)).toEqual(["hello", "hi there", "", "PR #12 waits on you"])
  expect(visible[2]?.tools.map((tool) => tool.callId)).toEqual(["c2"])
})
