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
  keptPanel,
  openActiveBrowser,
  openBrowser,
  openFile,
  panelShown,
  parkedBrowserOf,
  setActiveBrowserContext,
  showPanel,
} = await import("../src/panels/panel-state.ts")
const { isBrowserDismissed } = await import("../src/panels/panel-marks.ts")
const { columnOf } = await import("../src/panels/panel-model.ts")
const { browserUrl } = await import("../src/browser/browser-tabs.ts")

test("a task's panel is its own: another task opening or closing one changes nothing for it", () => {
  openFile("A", "README.md")
  expect(panelShown("A")).toBe(true)
  expect(panelShown("B")).toBe(false)

  showPanel("B", "files")
  expect(panelShown("B")).toBe(true)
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

test("with Open sessions in Chat on, a phone lands in Chat unless that session was switched back or has no chat", async () => {
  const { followNarrowView, narrowTo, narrowView, openNarrowView, pickNarrowView, viewBehind } = await import(
    "../src/panels/panel-layout.ts"
  )
  const { opensInChat, setPhoneChatFirst } = await import("../src/panels/phone-chat-first.ts")
  const engine = { id: "claude", protocol: "claude" }
  const tasks = [
    { id: "H", engine },
    { id: "I", engine },
    { id: "bot", engine, connector: "bot" },
  ]
  const tabs = {
    H: [{ id: "tab-1", kind: "engine", engineProtocol: "claude" }],
    I: [
      { id: "tab-1", kind: "engine", engineProtocol: "claude" },
      { id: "tab-2", kind: "shell" },
    ],
    bot: [{ id: "tab-1", kind: "engine", engineProtocol: "claude" }],
  }
  let at: { taskId: string | null; tabId: string | null } = { taskId: "H", tabId: "tab-1" }
  const model = {
    tasks: { get: () => ({ tasks }) },
    tabs: { get: () => tabs },
    selection: { get: () => at },
  } as unknown as Parameters<typeof opensInChat>[0]
  const open = (taskId: string, tabId: string) => {
    const last = at
    at = { taskId, tabId }
    followNarrowView(last, at, opensInChat(model, taskId, tabId))
    return narrowView.get()
  }
  setPhoneChatFirst(model, false)
  openNarrowView("H", "tab-1")
  pickNarrowView("H", "tab-1", "terminal")
  expect(open("I", "tab-1")).toBe("terminal")

  setPhoneChatFirst(model, true)
  expect(narrowView.get()).toBe("chat")
  expect(open("H", "tab-1")).toBe("chat")
  expect(open("I", "tab-2")).toBe("terminal")
  expect(open("bot", "tab-1")).toBe("terminal")

  open("H", "tab-1")
  narrowTo("H", "files")
  openNarrowView("H", "tab-1", true)
  expect(narrowView.get()).toBe("files")
  expect(viewBehind("H", false)).toBe("chat")

  pickNarrowView("H", "tab-1", "terminal")
  open("I", "tab-1")
  expect(open("H", "tab-1")).toBe("terminal")

  setPhoneChatFirst(model, false)
  expect(open("I", "tab-1")).toBe("terminal")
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

test("manual collapse suppresses agent panel-show reopen and updates parked tab silently", () => {
  openBrowser("F", "http://127.0.0.1:5173/page1")
  closePanelColumn("F", "browser")
  expect(panelShown("F")).toBe(false)
  expect(isBrowserDismissed("F")).toBe(true)

  applyPanelPush({ taskId: "F", view: "browser", url: "http://127.0.0.1:5173/page4", at: 2 }, "F")
  expect(panelShown("F")).toBe(false)
  expect(parkedBrowserOf("F")?.tabs.map(browserUrl)).toEqual(["http://127.0.0.1:5173/page4"])

  showPanel("F", "browser")
  expect(panelShown("F")).toBe(true)
  expect(isBrowserDismissed("F")).toBe(false)
  expect(columnOf(keptPanel("F"), "browser")).toMatchObject({ kind: "browser" })
})

test("on a phone a page an agent opens waits behind the page being read, and is the one shown otherwise", async () => {
  const { narrowView } = await import("../src/panels/panel-layout.ts")
  const wide = window.matchMedia
  Object.assign(window, { matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }) })
  const browser = () => {
    const col = columnOf(keptPanel("PH"), "browser")
    if (col?.kind !== "browser") throw new Error("no browser")
    return { urls: col.tabs.map(browserUrl), shown: browserUrl(col.tabs.find((tab) => tab.id === col.active)!) }
  }
  try {
    narrowView.set("chat")
    applyPanelPush({ taskId: "PH", view: "files", path: "index.html", at: 1 }, "PH")
    expect(narrowView.get()).toBe("chat")
    expect(browser()).toEqual({ urls: ["file:index.html"], shown: "file:index.html" })

    narrowView.set("browser")
    applyPanelPush({ taskId: "PH", view: "files", path: "menu.html", at: 2 }, "PH")
    applyPanelPush({ taskId: "PH", view: "browser", url: "http://localhost:3000/", at: 3 }, "PH")
    expect(browser()).toEqual({
      urls: ["file:index.html", "file:menu.html", "http://localhost:3000/"],
      shown: "file:index.html",
    })

    narrowView.set("chat")
    applyPanelPush({ taskId: "PH", view: "files", path: "menu.html", at: 4 }, "PH")
    expect(browser().shown).toBe("file:menu.html")
  } finally {
    narrowView.set("terminal")
    Object.assign(window, { matchMedia: wide })
  }
})

test("focusDesktopBrowserTab ignores wrong-session auto-open and respects dismissal unless forced", () => {
  focusDesktopBrowserTab({
    taskId: "BG",
    desktopTabId: "b-9",
    url: "http://127.0.0.1:3000/bg",
    hereTaskId: "FG",
    forceOpen: false,
  })
  expect(panelShown("BG")).toBe(false)
  expect(parkedBrowserOf("BG")?.tabs.map(browserUrl)).toEqual(["http://127.0.0.1:3000/bg"])

  openBrowser("FG", "http://127.0.0.1:3000/fg")
  closePanelColumn("FG", "browser")
  focusDesktopBrowserTab({
    taskId: "FG",
    desktopTabId: "b-10",
    url: "http://127.0.0.1:3000/fg2",
    hereTaskId: "FG",
    forceOpen: false,
  })
  expect(panelShown("FG")).toBe(false)
  expect(parkedBrowserOf("FG")?.tabs.map(browserUrl)).toEqual(["http://127.0.0.1:3000/fg2"])

  focusDesktopBrowserTab({
    taskId: "FG",
    desktopTabId: "b-10",
    url: "http://127.0.0.1:3000/fg2",
    hereTaskId: "FG",
    forceOpen: true,
  })
  expect(panelShown("FG")).toBe(true)
})

test("a window a page opened gets a tab of its own, and closing it goes back to that page", () => {
  const [page, popup] = ["http://127.0.0.1:3000/draft", "http://127.0.0.1:3000/signin"]
  const tabs = () => {
    const col = columnOf(keptPanel("P"), "browser")
    return col?.kind === "browser" ? { urls: col.tabs.map(browserUrl), active: col.active } : null
  }
  openBrowser("P", page)
  const shown = { taskId: "P", desktopTabId: "b-2", url: popup, hereTaskId: "P" }
  focusDesktopBrowserTab({ ...shown, place: { newTab: true, reuseSameOrigin: false } })
  expect(tabs()).toEqual({ urls: [page, popup], active: "t2" })
  focusDesktopBrowserTab({ ...shown, forceOpen: true, place: { newTab: false, reuseSameOrigin: false } })
  expect(tabs()).toEqual({ urls: [page, popup], active: "t2" })
  closeDesktopBrowserTab({ id: "b-2", panelKey: "P:t2" })
  expect(tabs()).toEqual({ urls: [page], active: "t1" })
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
