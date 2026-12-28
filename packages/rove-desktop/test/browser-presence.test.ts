import { describe, expect, mock, test } from "bun:test"
import type { ManagedTab } from "../src/browser/browser-tab"
import type { Overlay } from "../src/browser/presence/overlay"
import type { BrowserViewHost } from "../src/browser/view-host"

mock.module("electron", () => ({
  WebContentsView: class {},
  systemPreferences: { getAnimationSettings: () => ({ prefersReducedMotion: true }) },
}))

const { BrowserPresence } = await import("../src/browser/presence/presence")
const { DEFAULT_LABELS } = await import("../src/browser/presence/presence-look")
const { HOLD_MS, QUIET_MS, freshState, shownFor } = await import("../src/browser/presence/presence-state")

function stage() {
  const scripts: string[] = []
  const links: Array<(name: string) => void> = []
  const overlay = (url: string, onLink: (name: string) => void): Overlay => {
    links.push(onLink)
    return {
      view: {} as Overlay["view"],
      ready: () => true,
      run: async (script) => {
        scripts.push(script)
        return { width: 200 }
      },
      place: () => {},
      show: () => {},
      zoom: () => {},
      capture: async () => Buffer.alloc(0),
      close: () => {},
    }
  }
  const window = {
    isDestroyed: () => false,
    isVisible: () => true,
    isMinimized: () => false,
    contentView: { addChildView: () => {}, removeChildView: () => {} },
    webContents: { getZoomFactor: () => 1 },
  }
  const handed: string[] = []
  const presence = new BrowserPresence({ window } as unknown as BrowserViewHost, overlay, {
    take: (tab) => handed.push(`take ${tab.id}`),
    back: (tab) => handed.push(`back ${tab.id}`),
  })
  const tab = (id: string, more: Partial<ManagedTab> = {}) =>
    ({
      id,
      owner: "agent",
      visible: true,
      appliedBounds: { x: 0, y: 0, width: 800, height: 600 },
      view: { webContents: { getZoomFactor: () => 1, on: () => {} } },
      ...more,
    }) as unknown as ManagedTab
  return { presence, tab, scripts, links, handed }
}

describe("the agent's presence over a browser tab", () => {
  test("a tab on screen shows the pointer at the target and names what is being done", async () => {
    const { presence, tab } = stage()
    const page = tab("b-1")
    presence.act(page, "click", "")
    await presence.point(page, { x: 120, y: 80 }, "click", "Submit for review")
    expect(presence.info()).toMatchObject({
      tab: "b-1",
      cursor: true,
      hud: { phase: "work", text: "Clicking “Submit for review”", busy: true, action: "Take control" },
    })
    presence.settle(page, "no element matches")
    presence.sync()
    expect(presence.info().hud).toMatchObject({
      phase: "error",
      text: "Agent stopped",
      note: "Couldn’t find it on the page",
      title: "no element matches",
    })
  })

  test("a tab that is not on screen draws nothing and makes no overlay", async () => {
    const { presence, tab, links } = stage()
    const page = tab("b-1", { visible: false })
    presence.act(page, "click", "")
    await presence.point(page, { x: 120, y: 80 }, "click", "Next")
    presence.sync()
    expect(presence.info()).toMatchObject({ hud: null, cursor: false })
    expect(links.length).toBe(0)
  })

  test("a hand-off with a reason asks the person, who can hand back or dismiss it", () => {
    const { presence, tab, links, handed } = stage()
    const page = tab("b-1", { owner: "human", handoffReason: "Sign in to Shelf", handoffAt: 5 })
    presence.changed(page)
    expect(presence.info()).toMatchObject({
      cursor: false,
      hud: { phase: "ask", note: "Sign in to Shelf", action: "Done, hand back" },
    })
    links[0]?.("act")
    expect(handed).toEqual(["back b-1"])
    links[0]?.("dismiss")
    expect(presence.info().hud).toBe(null)
  })

  test("a tab the page opened is shown as the agent's at once, and closing it returns to the opener", async () => {
    const { presence, tab, links } = stage()
    const opener = tab("b-1")
    presence.act(opener, "click", "")
    await presence.point(opener, { x: 300, y: 200 }, "click", "Update sign-in")
    presence.settle(opener)
    const popup = tab("b-2", { openerId: "b-1" })
    presence.follow(popup)
    Object.assign(opener, { visible: false })
    presence.sync()
    expect(presence.info()).toMatchObject({
      tab: "b-2",
      cursor: false,
      hud: { text: "Agent has control", small: true },
    })
    presence.forget(popup)
    Object.assign(opener, { visible: true })
    presence.sync()
    expect(presence.info()).toMatchObject({
      tab: "b-1",
      cursor: false,
      hud: { text: "Agent has control", small: true },
    })
    links[0]?.("more")
    expect(presence.info().hud).toMatchObject({ text: "Agent has control", action: "Take control" })
  })

  test("one action keeps one label, then a small mark stays, then it leaves", () => {
    const { tab } = stage()
    const state = { ...freshState(tab("b-1"), "Working"), label: "Clicking “Next”", touchedAt: 1000, saidAt: 1000 }
    state.settledAt = 1200
    const at = (ms: number) => shownFor(state, DEFAULT_LABELS, 1000 + ms)
    expect(at(HOLD_MS - 1)).toMatchObject({ text: "Clicking “Next”", action: "Take control" })
    expect(at(HOLD_MS)).toMatchObject({ text: "Agent has control", small: true, action: "", more: "Take control" })
    expect(at(QUIET_MS + 1000)).toBe(null)
  })

  test("a quick read between two actions does not change the label", async () => {
    const { presence, tab } = stage()
    const page = tab("b-1")
    presence.act(page, "click", "")
    await presence.point(page, { x: 120, y: 80 }, "click", "Next")
    presence.settle(page)
    presence.act(page, "snap", "")
    presence.settle(page)
    presence.sync()
    expect(presence.info().hud).toMatchObject({ text: "Clicking “Next”" })
  })
  test("content that changes under the pointer loses it at once, and a page notice moves the label away", async () => {
    const { presence, tab, scripts } = stage()
    const page = tab("b-1")
    presence.act(page, "fill", "")
    await presence.point(page, { x: 400, y: 300 }, "type", "Email", [[300, 280, 500, 320]])
    expect(presence.info()).toMatchObject({ cursor: true, side: "bottom" })

    presence.act(page, "press", "Enter")
    await presence.point(page, null, "key", "Enter")
    expect(scripts, "the key is on the pointer before it is sent").toContain('badge("key", "Enter")')

    presence.seen(page, true, [[24, 540, 220, 580]])
    expect(presence.info(), "a notice at the bottom left is far from the label").toMatchObject({ side: "bottom" })
    presence.seen(page, true, [[300, 540, 520, 580]])
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(presence.info(), "a notice under the label sends it to the top").toMatchObject({ cursor: true, side: "top" })

    presence.seen(page, false, [])
    expect(presence.info()).toMatchObject({ cursor: false, hud: { text: "Pressing Enter" } })
  })

  test("a tab the person takes drops the pointer and the label, and a long reason can be opened in full", async () => {
    const { presence, tab, links } = stage()
    const page = tab("b-1")
    presence.act(page, "click", "")
    await presence.point(page, { x: 120, y: 80 }, "click", "Publish")
    Object.assign(page, { owner: "human", handoffReason: "Sign in with your own account", handoffAt: 7 })
    presence.changed(page)
    expect(presence.info()).toMatchObject({ cursor: false, hud: { phase: "ask", all: "Show all", full: false } })
    links[0]!("all")
    expect(presence.info().hud).toMatchObject({ phase: "ask", full: true })
  })
})
