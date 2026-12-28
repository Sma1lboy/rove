import { expect, test } from "bun:test"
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
const { botManagementItems } = await import("../src/rail/row-actions.tsx")

const bot = {
  id: "atlas",
  title: "Atlas",
  label: "Atlas",
  repo: "/bots/atlas",
  kind: "dir",
  connector: "bot",
} as TaskRow
const model = {
  tasks: { get: () => ({ tasks: [bot] }) },
  remote: { get: () => [] },
  client: { request: async () => ({}) },
} as unknown as AppModel
const labels = (row: TaskRow) => botManagementItems(model, row).map((item) => item.label)

test("the menu on the Bots page can stop a bot for a while or for good", () => {
  expect(labels(bot).slice(-2)).toEqual(["Hide from sidebar", "Delete bot…"])
})

test("a bot on another computer is not deleted from here", () => {
  expect(labels({ ...bot, machine: { id: "far", label: "far" } } as TaskRow)).not.toContain("Delete bot…")
})
