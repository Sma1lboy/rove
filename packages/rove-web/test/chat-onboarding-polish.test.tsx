import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { type EscapePress, escapeInterruptsChat } from "../src/keys/esc-interrupt.ts"
import type { AppModel } from "../src/model.ts"
import { canDismissNewSession } from "../src/new-session/new-session.ts"
import { createStore } from "../src/store.ts"
import { composing, noteCompositionEnd, resetCompositionEnd } from "../src/terminal/composer/ime.ts"
import { reclaimStopped } from "../src/terminal/composer/stop-turn.ts"
import { TermComposer } from "../src/terminal/composer/term-composer.tsx"
import { draftKey, restoreDrafts, setDraft } from "../src/terminal/composer/term-drafts.ts"
import { leaseGhosttySurface, liveGhosttyScreen } from "../src/terminal/desktop/desktop-ghostty-pool.ts"
import type { DesktopTerminalBridge } from "../src/terminal/desktop/desktop-terminal.ts"
import { hasPainted } from "../src/terminal/term-painted.ts"
import { headlessLive, liveKey } from "../src/transcript/headless-live.ts"
import { taskMetaKey } from "../src/transcript/notice-label.ts"
import { hasLiveScreen, screenFacts } from "../src/transcript/screen-chat.ts"
import { scrollToEnd, staysPinned, threadScrollHandlers } from "../src/transcript/transcript-follow.ts"
import { TaskTitlesFrom, ToolRow } from "../src/transcript/transcript-parts.tsx"

const prevStorage = globalThis.sessionStorage
const store = new Map<string, string>()

beforeEach(() => {
  store.clear()
  Object.assign(globalThis, {
    sessionStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    },
  })
  restoreDrafts()
  resetCompositionEnd()
})

afterEach(() => {
  headlessLive.set({})
  screenFacts.set({})
  resetCompositionEnd()
})

afterAll(() => {
  Object.assign(globalThis, { sessionStorage: prevStorage })
})

const scroller = (scrollHeight: number, clientHeight: number, scrollTop: number): HTMLElement =>
  ({ scrollHeight, clientHeight, scrollTop }) as unknown as HTMLElement

describe("transcript scroll pinning during streaming", () => {
  test("small upward trackpad scroll inside the bottom edge unpins immediately", () => {
    expect(staysPinned(scroller(2000, 800, 1190), true, 1200, 80)).toBe(false)
    expect(staysPinned(scroller(2000, 800, 1199), true, 1200, 80)).toBe(false)
  })

  test("content shrinking while pinned at exact bottom stays pinned", () => {
    expect(staysPinned(scroller(1500, 800, 700), true, 1200, 80)).toBe(true)
  })

  test("content that got shorter and then longer keeps the newest message, unless someone was scrolling up", () => {
    const el = scroller(2280, 800, 1100)
    expect(staysPinned(el, true, 1200, 80)).toBe(true)
    expect(staysPinned(el, true, 1200, 80, true)).toBe(false)
    expect(staysPinned(el, false, 1200, 80)).toBe(false)
  })

  test("the browser's find going to an older message leaves the end, also while the chat is growing", () => {
    expect(staysPinned(scroller(2280, 800, 700), true, 1200, 80)).toBe(false)
  })

  test("scrolling back down into bottom edge re-pins, and growth while pinned stays pinned", () => {
    expect(staysPinned(scroller(2000, 800, 1160), false, 900, 80)).toBe(true)
    expect(staysPinned(scroller(2000, 800, 800), false, 600, 80)).toBe(false)
    expect(staysPinned(scroller(2400, 800, 1200), true, 1200, 80)).toBe(true)
  })

  test("wheel up and downward touch pull unpin synchronously only when scrollable", () => {
    const pinned = { current: true }
    const lastTop = { current: 1200 }
    const touchY = { current: 0 }
    const handlers = threadScrollHandlers({
      pinned,
      lastTop,
      touchY,
      edge: 80,
      away: 400,
      setAway: () => {},
      note: () => {},
      canOlder: false,
      older: () => {},
    })
    handlers.onWheel({ deltaY: -12, currentTarget: scroller(600, 800, 0) } as never)
    expect(pinned.current).toBe(true)
    handlers.onWheel({ deltaY: -12, currentTarget: scroller(2000, 800, 1200) } as never)
    expect(pinned.current).toBe(false)

    pinned.current = true
    handlers.onTouchStart({ touches: [{ clientY: 100 }] } as never)
    handlers.onTouchMove({ touches: [{ clientY: 112 }], currentTarget: scroller(2000, 800, 1200) } as never)
    expect(pinned.current).toBe(false)
  })

  test("a chat the browser moved up while its height changed goes back to the end", () => {
    const pinned = { current: true }
    const lastTop = { current: 1200 }
    const el = scroller(2280, 800, 1100)
    threadScrollHandlers({
      pinned,
      lastTop,
      touchY: { current: 0 },
      edge: 80,
      away: 400,
      setAway: () => {},
      note: () => {},
      canOlder: false,
      older: () => {},
    }).onScroll({ currentTarget: el } as never)
    expect([pinned.current, el.scrollTop]).toEqual([true, 2280])
  })

  test("scrollToEnd jumps to bottom and syncs lastTop", () => {
    const el = { scrollHeight: 2400, scrollTop: 100 } as unknown as HTMLElement
    const lastTop = { current: 100 }
    scrollToEnd(el, lastTop)
    expect(el.scrollTop).toBe(2400)
    expect(lastTop.current).toBe(2400)
  })
})

describe("Desktop Ghostty paint notification and live screen chat", () => {
  test("cold Ghostty surface notes painted on first frame and exposes live screen reader", async () => {
    const frameCallbacks = new Map<string, Set<() => void>>()
    const bridge: DesktopTerminalBridge = {
      available: true,
      forceEnabled: false,
      create: async () => true,
      resize: async () => {},
      setAppearance: async () => {},
      setFocus: () => {},
      setVisible: () => {},
      sendKey: () => {},
      sendText: () => {},
      sendPreedit: () => {},
      sendPaste: () => {},
      mousePos: () => {},
      mouseButton: () => {},
      mouseScroll: () => {},
      performAction: async () => true,
      input: () => {},
      reattach: async () => {},
      getSelection: async () => "",
      getImePoint: async () => ({ x: 0, y: 0, width: 0, height: 0 }),
      destroy: async () => {},
      onEvent: () => () => {},
      onFrame: (id, fn) => {
        const set = frameCallbacks.get(id) ?? new Set()
        frameCallbacks.set(id, set)
        set.add(fn)
        return () => set.delete(fn)
      },
      benchViewport: async () => "line one\nline two",
    }
    const prevDoc = globalThis.document
    const prevWin = globalThis.window
    const host = {
      firstChild: null,
      insertBefore: () => {},
    } as unknown as HTMLElement
    const fakeDoc = {
      createElement: () => ({
        dataset: {},
        style: {},
        remove: () => {},
        append: () => {},
      }),
      body: { append: () => {} },
    }
    const fakeWin = {
      addEventListener: () => {},
      setTimeout: () => 1,
      clearTimeout: () => {},
      setInterval: () => 1,
      clearInterval: () => {},
    }
    Object.assign(globalThis, { document: fakeDoc, window: fakeWin })
    try {
      const taskId = "ghostty-paint-test-1"
      const stream = `${taskId}::tab-1`
      expect(hasPainted(taskId)).toBe(false)
      const leased = leaseGhosttySurface({
        bridge,
        expected: stream,
        taskId,
        tabId: "tab-1",
        host,
        width: 800,
        height: 600,
        scale: 2,
        appearance: { dark: true, foreground: "#fff", background: "#000", fontSize: 13, scrollback: 1000 },
        visible: true,
        focus: true,
      })
      expect(hasPainted(taskId)).toBe(false)
      for (const fn of frameCallbacks.get(leased.entry.surfaceId) ?? []) fn()
      expect(hasPainted(taskId)).toBe(true)

      const screen = liveGhosttyScreen(stream)
      expect(screen).not.toBeNull()
      expect(liveGhosttyScreen(stream)).toBe(screen)
      const rows = await screen!.read()
      expect(rows).toEqual([[{ text: "line one" }], [{ text: "line two" }]])
      const fakeModel = { client: {} } as unknown as AppModel
      expect(hasLiveScreen(fakeModel, taskId, "tab-1")).toBe(true)
      leased.release()
    } finally {
      Object.assign(globalThis, { document: prevDoc, window: prevWin })
    }
  })

  test("reclaimStopped returns without waiting when no live screen source is registered", async () => {
    const fakeModel = { client: {} } as unknown as AppModel
    const waits: number[] = []
    const result = await reclaimStopped(fakeModel, "missing-task", "tab-1", async (ms) => void waits.push(ms))
    expect(result).toBeNull()
    expect(waits).toEqual([])
  })
})

describe("Chat composer Stop button, Phone Send button, Escape interrupt, and WebKit IME", () => {
  function modelFor(status: "running" | "idle", connector?: string) {
    return {
      remote: createStore([]),
      tasks: createStore({
        tasks: [{ id: "T1", label: "Fix login", connector, tabStatus: { "tab-1": { kind: status } } }],
        gates: [],
      }),
      tabs: createStore({ T1: [{ id: "tab-1", kind: "engine" }] }),
      selection: createStore({ taskId: "T1", tabId: "tab-1" }),
      client: { on: () => () => {}, request: async () => ({}) },
    } as unknown as AppModel
  }

  test("running Chat composer keeps Stop reachable even when a follow-up draft is typed", () => {
    const key = draftKey("T1", "tab-1")
    setDraft(key, "Hold on, check auth.ts instead")
    const html = renderToStaticMarkup(<TermComposer model={modelFor("running")} taskId="T1" tabId="tab-1" chat />)
    expect(html).toContain('aria-label="Stop"')
    expect(html).toContain('type="submit"')
  })

  test("the send button of a working chat says what plain Enter does, which is another thing for a bot", () => {
    setDraft(draftKey("T1", "tab-1"), "and the tests")
    const label = (connector?: string) =>
      renderToStaticMarkup(<TermComposer model={modelFor("running", connector)} taskId="T1" tabId="tab-1" chat />)
    expect(label()).toContain("Send\nEnter: now, without stopping this turn")
    expect(label("bot")).toContain("Send\nEnter: when this turn ends")
  })

  test("phone Chat composer with typed text renders a visible enabled Send button", () => {
    const key = draftKey("T1", "tab-1")
    setDraft(key, "Phone composer touch test")
    const html = renderToStaticMarkup(
      <TermComposer model={modelFor("idle")} taskId="T1" tabId="tab-1" inPackage={{}} chat />,
    )
    expect(html).toContain('type="submit"')
    expect(html).toContain('aria-label="Send"')
    expect(html).not.toMatch(/type="submit"[^>]*disabled/)
  })

  test("escapeInterruptsChat fires only for bare Escape without overlays or IME", () => {
    const esc: EscapePress = {
      key: "Escape",
      keyCode: 27,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      isComposing: false,
      defaultPrevented: false,
    }
    expect(escapeInterruptsChat(esc, "none", { overlay: false, chat: true })).toBe(true)
    expect(escapeInterruptsChat(esc, "loose", { overlay: false, chat: true })).toBe(true)
    expect(escapeInterruptsChat(esc, "field", { overlay: false, chat: true })).toBe(false)
    expect(escapeInterruptsChat(esc, "pane", { overlay: false, chat: true })).toBe(false)
    expect(escapeInterruptsChat(esc, "none", { overlay: true, chat: true })).toBe(false)
    expect(escapeInterruptsChat({ ...esc, keyCode: 229 }, "none", { overlay: false, chat: true })).toBe(false)
  })

  test("WebKit confirming Enter right after compositionend is treated as composing", () => {
    noteCompositionEnd(1000)
    const enter = { key: "Enter", keyCode: 13, nativeEvent: { isComposing: false } }
    expect(composing(enter, 1010)).toBe(true)
    expect(composing(enter, 1030)).toBe(true)
    expect(composing(enter, 1031)).toBe(false)
  })
})

describe("New Session Escape dismissal", () => {
  const esc = {
    key: "Escape",
    keyCode: 27,
    defaultPrevented: false,
    isComposing: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
  }
  const idleEmpty = { empty: true, busy: false, overlayOpen: false, targetHasText: false }

  test("bare Escape on empty idle New Session dismisses back to active session", () => {
    expect(canDismissNewSession(esc, idleEmpty)).toBe(true)
  })

  test("does not dismiss when composer has text, is busy, has an open picker, or IME is composing", () => {
    expect(canDismissNewSession(esc, { ...idleEmpty, empty: false })).toBe(false)
    expect(canDismissNewSession(esc, { ...idleEmpty, busy: true })).toBe(false)
    expect(canDismissNewSession(esc, { ...idleEmpty, overlayOpen: true })).toBe(false)
    expect(canDismissNewSession(esc, { ...idleEmpty, targetHasText: true })).toBe(false)
    expect(canDismissNewSession({ ...esc, isComposing: true }, idleEmpty)).toBe(false)
    expect(canDismissNewSession({ ...esc, keyCode: 229 }, idleEmpty)).toBe(false)
    expect(canDismissNewSession({ ...esc, shiftKey: true }, idleEmpty)).toBe(false)
  })
})

test("a status change that only reorders the rows does not redraw the transcript's tool rows", () => {
  const [a, b] = [
    { id: "A", label: "a", pr: null },
    { id: "B", label: "b", pr: null },
  ]
  const key = (tasks: unknown[]) => taskMetaKey({ tasks, gates: [], attention: [] } as never)
  expect(key([b, a])).toBe(key([a, b]))
  expect(key([a, { ...b, label: "renamed" }])).not.toBe(key([a, b]))
})

describe("ToolRow running output subscription isolation", () => {
  test("running ToolRow reads live output via TaskTitlesFrom while settled ToolRow ignores it", () => {
    const model = {
      remote: createStore([]),
      tasks: createStore({ tasks: [{ id: "T1", label: "Work" }], gates: [] }),
      tabs: createStore({ T1: [{ id: "tab-1", kind: "engine" }] }),
      selection: createStore({ taskId: "T1", tabId: "tab-1" }),
      select: () => {},
    } as unknown as AppModel
    headlessLive.set({
      [liveKey("T1", "tab-1")]: {
        working: true,
        text: "",
        tool: "Bash test",
        toolId: "call-live",
        output: "streaming stdout line",
        ask: null,
        modes: [],
      } as never,
    })
    const liveHtml = renderToStaticMarkup(
      <TaskTitlesFrom model={model} taskId="T1">
        <ToolRow tool={{ callId: "call-live", name: "Bash", summary: "test" }} failed={false} running show={{}} />
      </TaskTitlesFrom>,
    )
    const settledHtml = renderToStaticMarkup(
      <TaskTitlesFrom model={model} taskId="T1">
        <ToolRow tool={{ callId: "call-live", name: "Bash", summary: "test" }} failed={false} show={{}} />
      </TaskTitlesFrom>,
    )
    expect(liveHtml).toContain("streaming stdout line")
    expect(settledHtml).not.toContain("streaming stdout line")
  })
})
