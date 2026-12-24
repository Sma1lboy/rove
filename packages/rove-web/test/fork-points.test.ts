import { expect, test } from "bun:test"
import type { MessageVia } from "@sma1lboy/rove-core/types/engine.ts"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { BridgeRequestError } from "../src/bridge.ts"
import type { AppModel } from "../src/model.ts"
import { forkPoints, useForks } from "../src/transcript/rewind/use-forks.ts"
import { type RawMessage, addPage, visibleEntries } from "../src/transcript/transcript-data.ts"
import { toasts } from "../src/ui.ts"

const NONE = {
  entries: [],
  failed: new Set<string>(),
  declined: new Set<string>(),
  outputs: new Map(),
  toolImages: new Map(),
  ended: new Map(),
  thoughts: new Map(),
}
const said = (role: string, text: string, ref?: string, via?: MessageVia): RawMessage => ({
  role,
  blocks: [{ type: "text", text }],
  ...(ref ? { ref } : {}),
  ...(via ? { via } : {}),
})
const points = (messages: readonly RawMessage[], live = false) =>
  Object.fromEntries(forkPoints(visibleEntries(addPage(NONE, messages, 0)), live))

test("every message you sent, and the last reply of each finished turn, can be forked from", () => {
  const talk = [
    said("assistant", "from a page not loaded yet"),
    said("user", "one", "u1"),
    said("assistant", "looking"),
    said("assistant", "done one"),
    said("user", "two", "u2"),
    said("assistant", "working"),
  ]
  expect(points(talk)).toEqual({ 1: "u1", 3: "u1", 4: "u2", 5: "u2" })
  expect(points(talk, true)).toEqual({ 1: "u1", 3: "u1", 4: "u2" })
})

test("a reply to someone else in the chat is forked after that message, not after your last one", () => {
  const peer = { connector: "weixin", owner: false, text: "from someone else" } as const
  expect(
    points([
      said("user", "one", "u1"),
      said("assistant", "done one"),
      said("user", "raw", "p1", peer),
      said("assistant", "done for the peer"),
    ]),
  ).toEqual({ 0: "u1", 1: "u1", 3: "p1" })
})

test("an engine whose conversation cannot be copied offers only your own messages", () => {
  expect(points([said("user", "one", "@1700000000000"), said("assistant", "done")])).toEqual({ 0: "@1700000000000" })
})

test("one place is forked once at a time, and a dropped link says to look before trying again", async () => {
  const drops: (() => void)[] = []
  const request = () =>
    new Promise((_, reject) => drops.push(() => reject(new BridgeRequestError("NOT_CONNECTED", "connection lost"))))
  const model = { client: { request } } as unknown as AppModel
  const entries = visibleEntries(addPage(NONE, [said("user", "one", "u1"), said("assistant", "done")], 0))
  let fork: ReturnType<typeof useForks>["fork"]
  const Chat = () => {
    fork = useForks({ model, taskId: "t-once", tabId: "tab-1", entries, live: false }).fork
    return null
  }
  renderToStaticMarkup(createElement(Chat))
  const reply = entries[1] as (typeof entries)[number]
  const first = fork?.(reply, "u1")
  await fork?.(reply, "u1")
  expect(drops).toHaveLength(1)
  drops[0]?.()
  await first
  expect(toasts.get().at(-1)?.text).toContain("before you try again")
  void fork?.(reply, "u1")
  expect(drops).toHaveLength(2)
})
