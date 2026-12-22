import { afterEach, expect, test } from "bun:test"
import { askBotFile } from "../src/bots/bot-file.tsx"
import type { AppModel } from "../src/model.ts"
import { createStore } from "../src/store.ts"
import { liveKey } from "../src/transcript/headless-live.ts"
import { outbox } from "../src/transcript/outbox.tsx"

const taskId = "alfred"
const before = outbox.get()
afterEach(() => outbox.set(before))

function bot() {
  const sent: unknown[] = []
  const model = {
    tasks: createStore({ tasks: [{ id: taskId, connector: "bot" }] }),
    tabs: createStore({
      [taskId]: [
        { id: "tab-1", kind: "engine" },
        { id: "tab-2", kind: "engine" },
      ],
    }),
    client: {
      async request(op: string, args: unknown) {
        sent.push({ op, args })
        return { delivered: false, reason: "offline" }
      },
    },
  } as unknown as AppModel
  return { sent, model }
}

test.each(["MEMORY.md", "SOUL.md"])(
  "a failed request for %s is visible in the selected engine's outbox",
  async (name) => {
    const { model, sent } = bot()
    const tabId = "tab-2"
    await askBotFile({ model, taskId, tabId, name, busy: true }, "Use short replies")
    expect(sent).toEqual([
      {
        op: "tab.send",
        args: {
          taskId,
          tabId,
          prompt: expect.stringContaining(name),
          once: expect.any(String),
          aside: true,
          followUp: true,
        },
      },
    ])
    const [failed] = outbox.get()[liveKey(taskId, tabId)] ?? []
    expect(failed.text).toContain("Use short replies")
    expect(failed.failed).toContain("offline")
    expect(outbox.get()[liveKey(taskId, "tab-1")]).toBeUndefined()
  },
)

test("a file request with no engine selection uses the normal bot startup tab", async () => {
  const { model, sent } = bot()
  await askBotFile({ model, taskId, name: "MEMORY.md", busy: false }, "Send the brief weekly")
  expect(sent).toEqual([
    {
      op: "tab.send",
      args: { taskId, tabId: "tab-1", prompt: expect.any(String), once: expect.any(String), aside: true },
    },
  ])
})
