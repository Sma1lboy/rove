import { afterEach, expect, test } from "bun:test"
import { BridgeRequestError } from "../src/bridge.ts"
import { liveKey } from "../src/headless-live.ts"
import type { AppModel } from "../src/model.ts"
import { deliver, outbox } from "../src/outbox.tsx"
import { createStore } from "../src/store.ts"
import { engineTabId } from "../src/term-contract.ts"

afterEach(() => outbox.set({}))

const taskId = "alfred"
const text = "Update your MEMORY.md: Keep the weekly brief short"

function bot() {
  const sent: (string | undefined)[] = []
  const model = {
    tasks: createStore({ tasks: [{ id: taskId, connector: "bot" }] }),
    tabs: createStore({}),
    client: {
      async request(_op: string, args: { tabId?: string }) {
        sent.push(args.tabId)
        if (args.tabId) throw new BridgeRequestError("TAB_NOT_FOUND", "Tab closed")
        return { delivered: true }
      },
    },
  } as unknown as AppModel
  return { sent, model }
}

test("a closed secondary bot tab keeps its failed file request for retry without redirecting to the primary", async () => {
  const { model, sent } = bot()
  const tabs = [
    { id: "tab-1", kind: "engine" },
    { id: "tab-2", kind: "engine" },
  ]
  const tab = engineTabId(tabs, "tab-2") ?? "tab-1"
  await expect(deliver(model, taskId, tab, text, false)).rejects.toThrow("Tab closed")
  const [failed] = outbox.get()[liveKey(taskId, "tab-2")] ?? []
  expect(failed.text).toBe(text)
  expect(failed.failed).toBeTruthy()
  await expect(deliver(model, taskId, tab, failed.text, false, { again: failed.id })).rejects.toThrow("Tab closed")
  expect(sent).toEqual(["tab-2", "tab-2"])
  expect(outbox.get()[liveKey(taskId, "tab-1")]).toBeUndefined()
})

test("a cold bot can still start when the default tab is not provisioned", async () => {
  const { model, sent } = bot()
  expect((await deliver(model, taskId, "tab-1", text, false)).delivered).toBe(true)
  expect(sent).toEqual(["tab-1", undefined])
})
