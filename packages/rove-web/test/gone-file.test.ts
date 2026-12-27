import { afterAll, beforeEach, expect, test } from "bun:test"
import type { TaskRow } from "rove-bridge/protocol"
import { BridgeRequestError } from "../src/bridge.ts"
import type { AppModel } from "../src/model.ts"
import { createStore } from "../src/store.ts"

const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage")
afterAll(() => {
  if (before) Object.defineProperty(globalThis, "localStorage", before)
  else Reflect.deleteProperty(globalThis, "localStorage")
})
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  writable: true,
  value: { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 },
})
const { goneFile } = await import("../src/browser/gone-file.ts")
const { DRAFTS } = await import("../src/editor/drafts/window-drafts.ts")
const { lastReply } = await import("../src/lib/remembered.ts")
const { fileSource } = await import("../src/files/file-source.ts")

const task = { id: "T1", title: "One", repo: "/r/one" } as unknown as TaskRow
let replies: Record<string, unknown> = {}
const model = {
  tasks: createStore({ tasks: [task] }),
  remote: createStore([]),
  client: {
    request: async (op: string, args: { refresh?: boolean }) => {
      const reply = replies[args.refresh ? `${op} again` : op]
      if (reply instanceof Error) throw reply
      return reply
    },
  },
} as unknown as AppModel
const missing = new BridgeRequestError("NOT_FOUND", "a.ts does not exist")

beforeEach(() => {
  replies = {}
})

test("a deleted file is gone, one that is there or cannot be asked about is not", async () => {
  replies = { "file.part": missing, "files.list": { files: ["a.ts"] }, "files.list again": { files: ["b.ts"] } }
  expect(await goneFile(model, "T1", "file:a.ts")).toBe(true)
  expect(lastReply<{ files: string[] }>(model, "files.list", { taskId: "T1" })?.files).toEqual(["b.ts"])
  replies = { "file.part": { version: "1", size: 1 } }
  expect(await goneFile(model, "T1", "file:a.ts")).toBe(false)
  replies = { "file.part": new BridgeRequestError("NOT_CONNECTED", "offline") }
  await expect(goneFile(model, "T1", "file:a.ts")).rejects.toThrow("offline")
  expect(await goneFile(model, "T1", "http://127.0.0.1:3000/")).toBe(false)
})

test("a deleted file with unsaved text stays open", async () => {
  const { key } = fileSource(model, "T1", "kept.ts")
  DRAFTS.set(key, { text: "mine", base: null, held: false })
  replies = { "file.part": missing }
  expect(await goneFile(model, "T1", "file:kept.ts")).toBe(false)
  DRAFTS.delete(key)
})

test("a deleted project document is gone, a renamed one is not", async () => {
  replies = { "doc.read": { doc: null }, "doc.history": { docs: [] } }
  expect(await goneFile(model, "T1", "doc:plan.md")).toBe(true)
  replies = {
    "doc.read": { doc: null },
    "doc.history": { docs: [{ name: "new.md", deleted: false, was: ["plan.md"] }] },
  }
  expect(await goneFile(model, "T1", "doc:plan.md")).toBe(false)
})
