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
const {
  applyPanelPush,
  closeDesktopBrowserTab,
  closePanelColumn,
  focusDesktopBrowserTab,
  launchPanel,
  openActiveBrowser,
  openBrowser,
  openFile,
  panelShown,
  parkedBrowserOf,
  setActiveBrowserContext,
} = await import("../src/panels/panel-state.ts")
const { isBrowserDismissed } = await import("../src/panels/panel-marks.ts")
const { panelOpen } = await import("../src/panels/panel-layout.ts")
const { browserUrl } = await import("../src/browser/browser-tabs.ts")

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

test("a view picked before the session's tab is known stays when the tab arrives", async () => {
  const { followNarrowView, narrowTo, narrowView, openNarrowView } = await import("../src/panels/panel-layout.ts")
  const early = { taskId: "F", tabId: null }
  const arrived = { taskId: "F", tabId: "tab-1" }
  openNarrowView("F", null)
  narrowTo("F", "files")
  followNarrowView(early, arrived)
  expect(narrowView.get()).toBe("files")
  narrowTo("F", "browser")

  followNarrowView(arrived, { taskId: "G", tabId: null })
  expect(narrowView.get()).toBe("terminal")
  followNarrowView({ taskId: "G", tabId: null }, arrived)
  expect(narrowView.get()).toBe("browser")
})

test("toggling Browser off via launcher preserves open tabs and restores them on reopen", () => {
  openBrowser("E", "http://127.0.0.1:5173/dashboard")
  expect(panelShown("E")).toBe(true)

  launchPanel("E", "browser")
  expect(panelShown("E")).toBe(false)
  expect(isBrowserDismissed("E")).toBe(true)
  expect(parkedBrowserOf("E")?.tabs.map(browserUrl)).toEqual(["http://127.0.0.1:5173/dashboard"])

  launchPanel("E", "browser")
  expect(panelShown("E")).toBe(true)
  expect(isBrowserDismissed("E")).toBe(false)
  expect(parkedBrowserOf("E")).toBeNull()
})

test("manual collapse suppresses agent panel-show reopen and updates parked tab silently", () => {
  openBrowser("F", "http://127.0.0.1:5173/page1")
  closePanelColumn("F", "browser")
  expect(panelShown("F")).toBe(false)
  expect(isBrowserDismissed("F")).toBe(true)

  applyPanelPush({ taskId: "F", view: "browser", url: "http://127.0.0.1:5173/page4", at: 2 }, "F")
  expect(panelShown("F")).toBe(false)
  expect(parkedBrowserOf("F")?.tabs.map(browserUrl)).toEqual(["http://127.0.0.1:5173/page4"])

  launchPanel("F", "browser")
  expect(panelShown("F")).toBe(true)
  expect(isBrowserDismissed("F")).toBe(false)
})

test("focusDesktopBrowserTab ignores wrong-session auto-open and respects dismissal unless forced", () => {
  panelOpen.set(false)
  focusDesktopBrowserTab({
    taskId: "BG",
    desktopTabId: "b-9",
    url: "http://127.0.0.1:3000/bg",
    hereTaskId: "FG",
    forceOpen: false,
  })
  expect(panelOpen.get()).toBe(false)
  expect(parkedBrowserOf("BG")?.tabs.map(browserUrl)).toEqual(["http://127.0.0.1:3000/bg"])

  openBrowser("FG", "http://127.0.0.1:3000/fg")
  launchPanel("FG", "browser")
  panelOpen.set(false)
  focusDesktopBrowserTab({
    taskId: "FG",
    desktopTabId: "b-10",
    url: "http://127.0.0.1:3000/fg2",
    hereTaskId: "FG",
    forceOpen: false,
  })
  expect(panelOpen.get()).toBe(false)
  expect(parkedBrowserOf("FG")?.tabs.map(browserUrl)).toEqual(["http://127.0.0.1:3000/fg2"])

  focusDesktopBrowserTab({
    taskId: "FG",
    desktopTabId: "b-10",
    url: "http://127.0.0.1:3000/fg2",
    hereTaskId: "FG",
    forceOpen: true,
  })
  expect(panelOpen.get()).toBe(true)
})

test("closeDesktopBrowserTab removes closed native tab without leaving zombies", () => {
  openBrowser("Z", "http://127.0.0.1:5173/one")
  expect(panelShown("Z")).toBe(true)
  closeDesktopBrowserTab({ id: "b-1", panelKey: "Z:t1" })
  expect(panelShown("Z")).toBe(false)
})

test("openActiveBrowser opens loopback URLs in the active task", () => {
  setActiveBrowserContext(null)
  expect(openActiveBrowser("http://localhost:5173/")).toBe(false)
  setActiveBrowserContext("L1")
  expect(openActiveBrowser("http://localhost:5173/app")).toBe(true)
  expect(panelShown("L1")).toBe(true)
})
