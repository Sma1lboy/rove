import { expect, test } from "bun:test"
import { connectorReply } from "../src/connector-reply.ts"
import { EMPTY, addPage } from "../src/transcript-data.ts"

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
