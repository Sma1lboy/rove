import { expect, test } from "bun:test"
import type { HeadlessLive } from "@sma1lboy/rove-core/engine/headless/live.ts"
import { connectorReply } from "../src/connector-reply.ts"
import { liveQuiet, unsettled } from "../src/headless-live.ts"
import { EMPTY, addPage, entryCopyText, visibleEntries } from "../src/transcript-data.ts"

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

test("the text a bot sends out through a connector is read back from its send command", () => {
  expect(connectorReply({ command: 'rove weixin send "PR 已合并。\\n剩一个 \\"flaky\\" 测试"' })).toEqual({
    connector: "weixin",
    text: 'PR 已合并。\n剩一个 "flaky" 测试',
  })
  expect(connectorReply({ cmd: '"$ROVE_BIN_PATH" weixin send "收到"' })).toEqual({
    connector: "weixin",
    text: "收到",
  })
  expect(connectorReply({ command: "/opt/rove weixin send --attach '/tmp/a b.png' '看图'" })?.text).toBe("看图")
  expect(connectorReply({ command: "rove weixin send --file /tmp/long.md" })).toBeNull()
  expect(
    connectorReply({
      command:
        "lark-cli im +messages-reply --as bot --message-id om_1 --reply-in-thread --markdown \"$(cat <<'EOF'\n合了，**#12**\nEOF\n)\"",
    }),
  ).toEqual({ connector: "lark", text: "合了，**#12**" })
  expect(connectorReply({ command: "rove weixin status" })).toBeNull()
  expect(connectorReply({ command: 'rove api send --prompt "x"' })).toBeNull()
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
    ["assistant", "", ["失败测试"]],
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
