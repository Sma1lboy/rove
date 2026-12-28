import { afterAll, describe, expect, spyOn, test } from "bun:test"
import { followVisualViewport } from "@sma1lboy/rove-ui/follow-viewport.ts"
import type { TabRow, TaskRow } from "rove-bridge/protocol"

const prevStorage = globalThis.localStorage
const prevWindow = Reflect.get(globalThis, "window")
const prevDocument = Reflect.get(globalThis, "document")
const prevHTMLElement = Reflect.get(globalThis, "HTMLElement")

class StubElement {
  isConnected = true
  isContentEditable = false
  tagName = "BUTTON"
  focused = 0
  closest() {
    return null
  }
  focus() {
    this.focused++
  }
}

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

const { BridgeClient } = await import("../src/bridge.ts")
const { resolveRemembered } = await import("../src/lib/remembered.ts")
const { AppModel } = await import("../src/model.ts")
const { narrowViewsFor } = await import("../src/rail/rail-chrome.tsx")
const { hasNoRepo } = await import("../src/review/code-home.ts")
const { freezeRowOrder } = await import("../src/rail/rail-slide.ts")
const { allCommands } = await import("../src/shell/commands.ts")
const { paletteMatchScore, rankPaletteTasks } = await import("../src/shell/palette/rank.ts")
const { closeDialogWithoutRestore, dialog } = await import("../src/ui.ts")
const { SETTINGS_DIALOG, SETTINGS_OVERLAY } = await import("../src/ui/pages/settings.ts")

afterAll(() => {
  Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true, value: prevStorage })
  if (prevWindow === undefined) Reflect.deleteProperty(globalThis, "window")
  else Reflect.set(globalThis, "window", prevWindow)
  if (prevDocument === undefined) Reflect.deleteProperty(globalThis, "document")
  else Reflect.set(globalThis, "document", prevDocument)
  if (prevHTMLElement === undefined) Reflect.deleteProperty(globalThis, "HTMLElement")
  else Reflect.set(globalThis, "HTMLElement", prevHTMLElement)
})

const task = (id: string, label: string, extra: Partial<TaskRow> = {}): TaskRow =>
  ({
    id,
    title: label,
    label,
    repo: "/acme/api",
    kind: "task",
    branch: id,
    rank: 1,
    order: 0,
    ...extra,
  }) as TaskRow

const tab = (id: string, kind: TabRow["kind"], title: string): TabRow =>
  ({ id, kind, title, alive: true, engineName: null, conversation: null, engineAlive: true }) as TabRow

describe("A -> B -> A active tab persistence", () => {
  test("selecting a task without an explicit tabId restores its last visited open tab", () => {
    const client = new BridgeClient("ws://test", "test")
    spyOn(client, "on").mockImplementation(() => () => {})
    spyOn(client, "request").mockImplementation(async () => ({}) as never)
    const model = new AppModel(client, { cacheBoot: false })
    model.tabs.set({
      a: [tab("tab-1", "engine", "Claude"), tab("tab-2", "shell", "Shell")],
      b: [tab("tab-b1", "engine", "Claude")],
    })

    model.select("a", "tab-2")
    expect(model.selection.get()).toEqual({ taskId: "a", tabId: "tab-2" })

    model.select("b")
    expect(model.selection.get()).toEqual({ taskId: "b", tabId: "tab-b1" })

    model.select("a")
    expect(model.selection.get()).toEqual({ taskId: "a", tabId: "tab-2" })

    model.tabs.set({
      ...model.tabs.get(),
      a: [tab("tab-1", "engine", "Claude")],
    })
    model.select("b")
    model.select("a")
    expect(model.selection.get()).toEqual({ taskId: "a", tabId: "tab-1" })
  })
})

describe("Spotlight ranking, recent sessions, and web shortcut", () => {
  test("word-boundary session title match outranks scattered fuzzy commands", () => {
    const rateTask = task("t1", "Add rate limiting to /auth", { branch: "add-rate-limiting" })
    const otherTask = task("t2", "Fix login redirect loop", { branch: "fix-login" })
    const { tasks, bestScore } = rankPaletteTasks("rate", [otherTask, rateTask], [])
    expect(tasks[0]?.id).toBe("t1")
    expect(bestScore).toBeGreaterThan(paletteMatchScore("rate", "Quick-fork into a new tab"))
    expect(bestScore).toBeGreaterThan(paletteMatchScore("rate", "Open GitHub issues"))
  })

  test("sessions with one name are listed by when they last changed, archived ones after", () => {
    const at = (id: string, day: number, over = {}) =>
      task(id, "Fix the login page", { updatedAt: `2026-12-${day}T09:00:00Z`, ...over })
    const all = [at("old", 10), at("shelved", 27, { archived: true }), at("new", 26), at("middle", 20)]
    const ids = (visits: { taskId: string }[]) => rankPaletteTasks("login", all, visits).tasks.map((row) => row.id)
    expect(ids([])).toEqual(["new", "middle", "old", "shelved"])
    expect(ids([{ taskId: "old" }])).toEqual(["new", "middle", "old", "shelved"])
  })

  test("empty query surfaces recent active sessions ordered by visits and skips archived or routine tasks", () => {
    const t1 = task("t1", "Alpha")
    const t2 = task("t2", "Beta")
    const t3 = task("t3", "Archived", { archived: true })
    const t4 = task("t4", "Routine", { routine: true })
    const { tasks } = rankPaletteTasks("", [t1, t2, t3, t4], [{ taskId: "t2" }, { taskId: "t1" }])
    expect(tasks.map((row) => row.id)).toEqual(["t2", "t1"])
  })

  test("palette.open is registered as a direct cmd+k / ctrl+k command in web mode", async () => {
    await import("../src/keys/workspace-keys.tsx")
    const direct = allCommands().find((c) => c.id === "palette.open" && !c.prefix)
    expect(direct?.chords).toContain("cmd+k")
    expect(direct?.chords).toContain("ctrl+k")
  })
})

describe("Sidebar rail hover freeze", () => {
  test("keeps frozen row order while updating row data in place, dropping deleted rows, and appending arrivals", () => {
    const frozenIds = ["a", "b", "c"]
    const live = [
      { id: "c", status: "urgent" },
      { id: "a", status: "idle" },
      { id: "d", status: "new" },
    ]
    const result = freezeRowOrder(live, frozenIds)
    expect(result.map((row) => row.id)).toEqual(["a", "c", "d"])
    expect(result[0]?.status).toBe("idle")
    expect(result[1]?.status).toBe("urgent")
    expect(freezeRowOrder(live, null)).toBe(live)
  })
})

describe("Mobile ergonomics and phone views sheet", () => {
  test("phone Views sheet excludes Bot for regular coding sessions and includes it only for bots", () => {
    const coding = narrowViewsFor(false)
    expect(coding).not.toContain("bot")
    expect(coding).toContain("terminal")
    expect(coding).toContain("chat")
    expect(coding).toContain("diff")

    const bot = narrowViewsFor(true)
    expect(bot).toContain("bot")
    expect(bot).not.toContain("chat")
  })

  test("Diff leaves the Views sheet only when the folder is known to be outside git", () => {
    const task = (changes?: TaskRow["changes"]) => ({ changes })
    expect(narrowViewsFor(false, hasNoRepo(task({ unreadable: true, noRepo: true })))).not.toContain("diff")
    for (const changes of [undefined, { unreadable: true }, { added: 0, deleted: 0 }] as const)
      expect(narrowViewsFor(false, hasNoRepo(task(changes)))).toContain("diff")
  })

  test("SETTINGS_DIALOG uses --vvh and clears bottom padding when keyboard is open", () => {
    expect(SETTINGS_DIALOG).toContain("w-narrow:h-(--vvh,100dvh)")
    expect(SETTINGS_DIALOG).not.toContain("w-narrow:h-dvh")
    expect(SETTINGS_DIALOG).toContain("w-narrow:pb-0")
    expect(SETTINGS_OVERLAY).toContain("w-narrow:top-(--vvt,0px)")
  })

  test("followVisualViewport sets --vvh from vv.height and --vvt from vv.offsetTop", () => {
    Object.defineProperty(globalThis, "HTMLElement", { configurable: true, writable: true, value: StubElement })
    const props = new Map<string, string>()
    const attrs = new Map<string, boolean>()
    const listeners: Record<string, (() => void)[]> = {}
    const vv = {
      height: 520.4,
      offsetTop: 44.2,
      scale: 1.5,
      addEventListener: (ev: string, fn: () => void) => {
        listeners[ev] = [...(listeners[ev] ?? []), fn]
      },
    }
    const fakeDoc = {
      activeElement: null,
      documentElement: {
        style: { setProperty: (k: string, v: string) => void props.set(k, v) },
        hasAttribute: (k: string) => attrs.get(k) === true,
        toggleAttribute: (k: string, force?: boolean) => void attrs.set(k, force ?? !attrs.get(k)),
      },
      querySelector: () => null,
      addEventListener: () => {},
    }
    const fakeWin = {
      visualViewport: vv,
      innerWidth: 390,
      innerHeight: 844,
      scrollY: 0,
      scrollTo: () => {},
      matchMedia: () => ({ matches: true }),
      addEventListener: () => {},
      setTimeout: (fn: () => void) => {
        fn()
        return 0
      },
    }
    Object.defineProperty(globalThis, "document", { configurable: true, writable: true, value: fakeDoc })
    Object.defineProperty(globalThis, "window", { configurable: true, writable: true, value: fakeWin })

    followVisualViewport()
    expect(props.get("--vvh")).toBe("520px")
    expect(props.get("--vvt")).toBe("44px")
    expect(attrs.get("data-keyboard")).toBe(true)
  })
})

describe("Dialog close without focus restore and stale cache errors", () => {
  test("closeDialogWithoutRestore closes dialog without restoring focus to the prior opener", () => {
    Object.defineProperty(globalThis, "HTMLElement", { configurable: true, writable: true, value: StubElement })
    const opener = new StubElement()
    const body = new StubElement()
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      writable: true,
      value: { activeElement: opener, body },
    })
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      writable: true,
      value: {
        setTimeout: (fn: () => void) => {
          fn()
          return 0
        },
      },
    })
    dialog.set("mock")
    expect(dialog.get()).toBe("mock")
    ;(globalThis.document as unknown as { activeElement: unknown }).activeElement = body
    closeDialogWithoutRestore()
    expect(dialog.get()).toBeNull()
    expect(opener.focused).toBe(0)
  })

  test("resolveRemembered keeps stale: true and failed: true when live refresh fails over a cached snapshot", () => {
    const cached = { usage: [{ vendor: "claude" }] }
    const out = resolveRemembered({
      last: { value: cached, kept: true },
      here: { failed: true, error: "bridge offline" },
      freshHit: false,
      reload: () => {},
    })
    expect(out.value).toBe(cached)
    expect(out.stale).toBe(true)
    expect(out.failed).toBe(true)
    expect(out.error).toBe("bridge offline")
  })
})
