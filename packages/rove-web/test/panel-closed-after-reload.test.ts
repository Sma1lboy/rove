import { afterAll, expect, test } from "bun:test"

const browser = {
  kind: "browser",
  active: "t1",
  recent: ["t1"],
  next: 2,
  tabs: [{ id: "t1", urls: ["http://localhost:1/old"], at: 0 }],
}
const kept = new Map<string, string>([
  ["rove.web.panels", JSON.stringify({ T: { columns: [browser], weights: {} } })],
  ["rove.web.stowedPanels", JSON.stringify({ T: ["browser"] })],
  ["rove.web.blocks", "{}"],
])
const storage = {
  getItem: (key: string) => kept.get(key) ?? null,
  setItem: (key: string, value: string) => void kept.set(key, value),
  removeItem: (key: string) => void kept.delete(key),
}
const wide = {
  innerWidth: 1440,
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
}
const before = (["localStorage", "window"] as const).map(
  (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
)
afterAll(() => {
  for (const [key, was] of before)
    if (was) Object.defineProperty(globalThis, key, was)
    else Reflect.deleteProperty(globalThis, key)
})
Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true, value: storage })
Object.defineProperty(globalThis, "window", { configurable: true, writable: true, value: wide })

test("a Browser the person closed stays closed after a reload when an agent shows a page, which waits behind its icon", async () => {
  const { applyPanelPush, panelShown, showPanel, keptPanel } = (await import(
    `../src/panels/panel-state.ts?${"reload"}`
  )) as typeof import("../src/panels/panel-state.ts")
  const { isPanelUnread } = await import("../src/panels/panel-marks.ts")
  applyPanelPush({ taskId: "T", view: "browser", url: "http://localhost:1/new", at: 1 }, "T")
  expect(panelShown("T")).toBe(false)
  expect(isPanelUnread("T", "browser")).toBe(true)
  showPanel("T", "browser")
  expect(JSON.stringify(keptPanel("T"))).toContain("http://localhost:1/new")
})
