import { afterAll, expect, test } from "bun:test"

const before = (["localStorage", "window"] as const).map(
  (key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
)
afterAll(() => {
  for (const [key, descriptor] of before) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor)
    else Reflect.deleteProperty(globalThis, key)
  }
})
const stored = new Map<string, string>()
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  writable: true,
  value: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  },
})
Object.defineProperty(globalThis, "window", {
  configurable: true,
  writable: true,
  value: { innerWidth: 1440, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) },
})
const { closePanelColumn, launchPanel, openFile, panelShown } = await import("../src/panels/panel-state.ts")

test("a task's panel is its own: another task opening or closing one changes nothing for it", () => {
  openFile("A", "README.md")
  expect(panelShown("A")).toBe(true)
  expect(panelShown("B")).toBe(false)

  launchPanel("B", "files")
  expect(panelShown("B")).toBe(true)
  launchPanel("B", "files")
  expect(panelShown("B")).toBe(false)
  expect(panelShown("A")).toBe(true)

  launchPanel("B", "files")
  closePanelColumn("B", "files")
  expect(panelShown("B")).toBe(false)
  expect(panelShown("A")).toBe(true)
})

test("the panel shows only beside its task: the New session composer and a page show none", async () => {
  const { newSession, page } = await import("../src/ui.ts")
  openFile("C", "README.md")
  expect(panelShown("C")).toBe(true)

  newSession.set({})
  expect(panelShown("C")).toBe(false)
  newSession.set(null)
  expect(panelShown("C")).toBe(true)

  page.set("routines")
  expect(panelShown("C")).toBe(false)
  page.set(null)
  expect(panelShown("C")).toBe(true)
})

test("the phone opens a session tab on the terminal until a view is picked there", async () => {
  const { narrowView, openNarrowView, pickNarrowView } = await import("../src/panels/panel-layout.ts")
  openNarrowView("D", "tab-1")
  expect(narrowView.get()).toBe("terminal")

  pickNarrowView("D", "tab-1", "chat")
  openNarrowView("D", "tab-2")
  expect(narrowView.get()).toBe("terminal")
  openNarrowView("D", "tab-1")
  expect(narrowView.get()).toBe("chat")
})
