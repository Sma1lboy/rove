import { expect, test } from "bun:test"
import { type AgentControlDeps, createAgentControl } from "../src/agent.ts"
import type { WeixinAgentState } from "../src/store.ts"

test("WeChat moved to another session goes back to the one it had when that is turned off", async () => {
  const own: WeixinAgentState = { taskId: "wechat", tab: "tab-2", conversations: [{ tab: "tab-2", startedAt: 1 }] }
  let stored: WeixinAgentState | undefined = own
  let override: { taskId: string; tab?: string } | null = { taskId: "bot", tab: "tab-1" }
  const ops = {
    markConnector: async () => {},
    tasks: async () => [{ id: "wechat" }, { id: "bot" }],
  } as unknown as AgentControlDeps["ops"]
  const control = createAgentControl({
    ops,
    dir: "/nowhere",
    override: () => override,
    read: () => stored,
    write: (next) => {
      stored = next
    },
    now: () => 2,
  })
  expect((await control.current()).agent).toMatchObject({ taskId: "bot", tab: "tab-1" })
  override = null
  expect((await control.current()).agent).toEqual(own)
  expect(stored).toEqual(own)
})
