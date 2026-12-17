import { afterEach, describe, expect, test } from "bun:test"
import type { TaskRow } from "rove-bridge/protocol"
import { deliverToSession, sessionTarget } from "../src/browser/browser-deliver.ts"
import { probeLoopbackUrl } from "../src/browser/browser-loopback-probe.ts"
import { isOverlayOccluding, rectsOverlap } from "../src/browser/desktop-browser.ts"
import { humanizeTabTarget, sameTabInfo } from "../src/browser/use-native-browser.ts"
import { locale } from "../src/i18n/index.ts"
import type { AppModel } from "../src/model.ts"
import { roveApiBrief } from "../src/mods/rove-api-brief.ts"
import { nextKeepAliveTasks } from "../src/panels/side-panel.tsx"
import { draftKey, getDraft, setDraft } from "../src/terminal/composer/term-drafts.ts"
import { type TermControl, registerTerm } from "../src/terminal/term-control.ts"
import { setChatMode } from "../src/transcript/chat-mode.ts"
import { handleLocalBrowserClick, isLocalBrowserHref } from "../src/transcript/markdown-body.tsx"
import { activeStream } from "../src/ui.ts"
import { toastPlacement } from "../src/ui/toaster.tsx"

afterEach(() => {
  activeStream.set(null)
  setChatMode("T-chat", false)
  setDraft(draftKey("T-chat", "eng-1"), "")
  locale.set("en")
  ;(globalThis as { window?: unknown }).window = undefined
})

describe("overlay rect-intersection occlusion", () => {
  const stage = { left: 900, top: 60, right: 1440, bottom: 900, width: 540, height: 840 }

  test("rectsOverlap checks true geometric overlap and rejects empty rects", () => {
    expect(rectsOverlap({ left: 10, top: 10, right: 200, bottom: 200, width: 190, height: 190 }, stage)).toBe(false)
    expect(rectsOverlap({ left: 850, top: 100, right: 950, bottom: 200, width: 100, height: 100 }, stage)).toBe(true)
    expect(rectsOverlap({ left: 950, top: 100, right: 950, bottom: 200, width: 0, height: 100 }, stage)).toBe(false)
  })

  test("unrelated sidebar menus do not occlude the browser while overlapping popovers do", () => {
    const fakeEl = (rect: typeof stage, attrs: Record<string, string | null> = {}) => ({
      hasAttribute: (name: string) => attrs[name] !== undefined && attrs[name] !== null,
      getAttribute: (name: string) => attrs[name] ?? null,
      getBoundingClientRect: () => rect,
    })

    const sidebarMenu = fakeEl({ left: 20, top: 120, right: 240, bottom: 320, width: 220, height: 200 })
    const hiddenDialog = fakeEl(
      { left: 400, top: 100, right: 1200, bottom: 700, width: 800, height: 600 },
      { "aria-hidden": "true" },
    )
    const overlappingPopover = fakeEl({ left: 1000, top: 80, right: 1200, bottom: 260, width: 200, height: 180 })

    const rootA = { querySelectorAll: () => [sidebarMenu, hiddenDialog] }
    expect(isOverlayOccluding(stage, rootA)).toBe(false)

    const rootB = { querySelectorAll: () => [sidebarMenu, overlappingPopover] }
    expect(isOverlayOccluding(stage, rootB)).toBe(true)
  })
})

describe("native browser state helpers", () => {
  test("sameTabInfo shallow-compares tab snapshots and humanizeTabTarget avoids raw tab ids", () => {
    const base = {
      id: "b-1",
      panelKey: "T1:t1",
      taskId: "T1",
      url: "http://localhost:5173/settings",
      title: "",
      loading: false,
      canGoBack: false,
      canGoForward: false,
      visible: true,
      active: true,
      owner: "human" as const,
    }
    expect(sameTabInfo(base, { ...base })).toBe(true)
    expect(sameTabInfo(base, { ...base, loading: true })).toBe(false)
    expect(humanizeTabTarget(base)).toBe("localhost:5173")
    expect(humanizeTabTarget({ ...base, title: "Dashboard" })).toBe("Dashboard")
    expect(humanizeTabTarget({ id: "b-1", url: "" })).toBe("Browser")
  })
})

describe("loopback reachability probe", () => {
  test("maps bridge browser.probeLocal results to ok, unreachable, refuses, and degrades gracefully on error", async () => {
    const clientOf = (reply: Promise<unknown>) => ({
      request: <T>() => reply as Promise<T>,
    })
    expect(
      await probeLoopbackUrl(clientOf(Promise.resolve({ reachable: true, frameable: true })), "http://127.0.0.1:5173/"),
    ).toBe("ok")
    expect(
      await probeLoopbackUrl(
        clientOf(Promise.resolve({ reachable: false, frameable: false })),
        "http://127.0.0.1:59999/",
      ),
    ).toBe("unreachable")
    expect(
      await probeLoopbackUrl(
        clientOf(Promise.resolve({ reachable: true, frameable: false, reason: "X-Frame-Options: DENY" })),
        "http://127.0.0.1:5173/deny",
      ),
    ).toBe("refuses")
    expect(await probeLoopbackUrl(clientOf(Promise.reject(new Error("UNKNOWN_OP"))), "http://127.0.0.1:5173/")).toBe(
      "ok",
    )
  })
})

describe("pick & annotate session delivery", () => {
  test("delivers to registered Ghostty/MacTerminal TermControl and returns OS focus", async () => {
    const pasted: string[] = []
    let termFocused = 0
    let rendererFocused = 0
    ;(globalThis as { window?: unknown }).window = {
      roveDesktop: {
        browser: {
          focusRenderer: async () => {
            rendererFocused++
          },
        },
      },
    }
    const control: TermControl = {
      stream: "T-ghost::eng-1",
      focus: () => {
        termFocused++
      },
      input: () => {},
      paste: (text) => pasted.push(text),
      scrollPages: () => {},
      hasSelection: () => false,
      copySelection: () => false,
      reset: () => {},
      reattach: async () => {},
      size: () => ({ cols: 80, rows: 24 }),
    }
    const off = registerTerm(control)
    activeStream.set("T-ghost::eng-1")
    const model = {
      selection: { get: () => ({ taskId: "T-ghost", tabId: "eng-1" }) },
      tabs: { get: () => ({ "T-ghost": [{ id: "eng-1", kind: "engine" }] }) },
      tasks: { get: () => ({ tasks: [] }) },
    } as unknown as AppModel
    try {
      const target = sessionTarget(model, "T-ghost")
      expect(target?.kind).toBe("terminal")
      const ok = await deliverToSession(model, "T-ghost", { text: "Picked <button>" })
      expect(ok).toBe(true)
      expect(pasted).toEqual(["Picked <button>"])
      expect(termFocused).toBe(1)
      expect(rendererFocused).toBe(1)
    } finally {
      off()
    }
  })

  test("delivers into Chat mode TermComposer draft when Chat mode is active", async () => {
    setChatMode("T-chat", true)
    const model = {
      selection: { get: () => ({ taskId: "T-chat", tabId: "eng-1" }) },
      tabs: { get: () => ({ "T-chat": [{ id: "eng-1", kind: "engine" }] }) },
      tasks: { get: () => ({ tasks: [] }) },
    } as unknown as AppModel
    const target = sessionTarget(model, "T-chat")
    expect(target?.kind).toBe("composer")
    const ok = await deliverToSession(model, "T-chat", { text: "Picked element on http://localhost:5173/" })
    expect(ok).toBe(true)
    expect(getDraft(draftKey("T-chat", "eng-1"))).toContain("Picked element on http://localhost:5173/")
  })
})

describe("toast placement", () => {
  test("moves toasts away from the right-side browser pane and annotate bar when side panel is open", () => {
    expect(toastPlacement({ narrow: false, panelOpen: false, panelExpanded: false })).toBe("bottom-right")
    expect(toastPlacement({ narrow: false, panelOpen: true, panelExpanded: false })).toBe("bottom-left")
    expect(toastPlacement({ narrow: false, panelOpen: true, panelExpanded: true })).toBe("top-center")
    expect(toastPlacement({ narrow: true, panelOpen: false, panelExpanded: false })).toBe("top-center")
  })
})

describe("markdown localhost links", () => {
  test("identifies localhost/127.0.0.1 http(s) URLs and routes unmodified clicks to Rove Browser", () => {
    expect(isLocalBrowserHref("http://localhost:5173/settings")).toBe(true)
    expect(isLocalBrowserHref("http://127.0.0.1:3000/")).toBe(true)
    expect(isLocalBrowserHref("https://github.com/org/repo")).toBe(false)
    expect(isLocalBrowserHref("mailto:a@b.com")).toBe(false)

    const opened: string[] = []
    let prevented = 0
    const event = (mods: Partial<{ metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) => ({
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      button: 0,
      preventDefault: () => {
        prevented++
      },
      ...mods,
    })

    expect(
      handleLocalBrowserClick(event(), "http://localhost:5173/app", (url) => {
        opened.push(url)
        return true
      }),
    ).toBe(true)
    expect(opened).toEqual(["http://localhost:5173/app"])
    expect(prevented).toBe(1)

    expect(handleLocalBrowserClick(event({ metaKey: true }), "http://localhost:5173/app", () => true)).toBe(false)
    expect(handleLocalBrowserClick(event(), "https://example.com/", () => true)).toBe(false)
  })
})

describe("session keep-alive pool", () => {
  const row = (id: string) => ({ id, title: id, label: id }) as unknown as TaskRow

  test("retains up to 4 most recent sessions with browsers and prunes closed ones", () => {
    const alive = new Set(["a", "b", "c", "d", "e"])
    let pool: TaskRow[] = []
    for (const id of ["a", "b", "c", "d", "e"]) {
      pool = nextKeepAliveTasks(pool, row(id), (tid) => alive.has(tid))
    }
    expect(pool.map((r) => r.id)).toEqual(["e", "d", "c", "b"])
    alive.delete("c")
    pool = nextKeepAliveTasks(pool, row("b"), (tid) => alive.has(tid))
    expect(pool.map((r) => r.id)).toEqual(["b", "e", "d"])
  })
})

describe("roveApiBrief web command summaries", () => {
  test("summarizes web nav, background nav, screenshot, snap, and handoff", () => {
    expect(roveApiBrief({ command: "rove api web nav http://localhost:5173/app" }, () => undefined)?.summary).toBe(
      "Opening localhost:5173 in the browser",
    )
    expect(
      roveApiBrief({ command: "rove api web nav http://localhost:5173/app --background" }, () => undefined)?.summary,
    ).toBe("Opening localhost:5173 in the background browser")
    expect(roveApiBrief({ command: "rove api web screenshot" }, () => undefined)?.summary).toBe(
      "Taking a browser screenshot",
    )
    expect(roveApiBrief({ command: "rove api web snap" }, () => undefined)?.summary).toBe("Reading the browser page")
    expect(roveApiBrief({ command: "rove api web handoff --owner human" }, () => undefined)?.summary).toBe(
      "Handing the browser over",
    )
  })
})
