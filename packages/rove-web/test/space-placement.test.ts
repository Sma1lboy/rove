import { afterEach, expect, test } from "bun:test"
import type { SpaceInfo } from "@sma1lboy/rove-mod-sdk/contract"
import type { TaskRow } from "rove-bridge/protocol"
import type { AppModel } from "../src/model.ts"

const g = globalThis as Record<string, unknown>
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: { language: "en-US", languages: ["en-US"], platform: "Linux", userAgent: "bun" },
})
g.window ??= globalThis
const memory = new Map<string, string>()
g.localStorage ??= {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => void memory.set(k, v),
  removeItem: (k: string) => void memory.delete(k),
}
g.sessionStorage ??= g.localStorage
g.location ??= { hash: "", search: "", pathname: "/", origin: "http://localhost", href: "http://localhost/" }
g.CSS = { ...(g.CSS as object), supports: () => true }
const { inSidebar, pinItems } = await import("../src/spaces/pinned/pin-menu.ts")
const { spaceMenu } = await import("../src/spaces/pinned/space-menu.tsx")
const { pins, setPin } = await import("../src/spaces/pinned/pins.ts")
const { spacesOf } = await import("../src/spaces/space-list.ts")

const info = (space: string, title: string, more: Partial<SpaceInfo> = {}): SpaceInfo => ({
  space,
  title,
  version: 1,
  good: 1,
  shared: false,
  ...more,
})
const pad = info("local.pad/board", "Scratchpad", { placement: ["chat"] })
const both = info("local.notes/board", "Notes", { placement: ["sidebar", "chat"] })
const usage = info("local.usage/board", "Usage")
const task = { id: "t1", title: "Fix login" } as TaskRow

function labels(...spaces: SpaceInfo[]): string[] {
  const client = { on: () => {}, onOpen: () => {}, request: async () => ({ spaces }) }
  spacesOf(client as never).set(spaces)
  return pinItems({ client } as unknown as AppModel, task).map(({ label }) => label)
}

afterEach(() => {
  for (const session of Object.keys(pins.get())) setPin(session, null)
})

test("a session offers only the spaces that say they go above a chat", () => {
  expect(labels(usage, pad)).toEqual(["Show “Scratchpad” above the chat"])
  expect(labels(usage)).toEqual([])
})

test("one put there before that rule can still be taken away", () => {
  setPin("t1", { space: usage.space })
  expect(labels(usage)).toEqual(["Take “Usage” away from the chat"])
})

test("the sidebar and the chat are two separate places", () => {
  const names = (space: SpaceInfo) => spaceMenu({} as AppModel, space).map(({ label }) => label)
  expect([usage, pad, both].map(inSidebar)).toEqual([true, false, true])
  expect(names(usage)).toEqual(["Hide from sidebar"])
  expect(names(pad)).toEqual(["Show above a chat…"])
  expect(names(both)).toEqual(["Show above a chat…", "Hide from sidebar"])
})
