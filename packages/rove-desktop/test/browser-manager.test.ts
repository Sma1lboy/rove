import { afterEach, describe, expect, mock, test } from "bun:test"
import { EventEmitter } from "node:events"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { BrowserWindow, WebContents, WebContentsView } from "electron"
import type { BrowserActionEvent, BrowserBounds, BrowserTabInfo } from "../src/browser/browser-protocol"
import type { ManagedTab } from "../src/browser/browser-tab"

mock.module("electron", () => ({
  WebContentsView: class {},
  session: { fromPartition: () => ({ setPermissionRequestHandler: () => {}, setPermissionCheckHandler: () => {} }) },
}))

const { BrowserManager } = await import("../src/browser/browser-manager")

const dirs: string[] = []
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true })
})

function makePng(width: number, height: number): Buffer {
  const buf = Buffer.alloc(32)
  buf[0] = 0x89
  buf[1] = 0x50
  buf[2] = 0x4e
  buf[3] = 0x47
  buf[4] = 0x0d
  buf[5] = 0x0a
  buf[6] = 0x1a
  buf[7] = 0x0a
  buf.writeUInt32BE(width, 16)
  buf.writeUInt32BE(height, 20)
  return buf
}

interface FakeTabHarness {
  readonly tab: ManagedTab
  readonly ops: string[]
  url: string
  title: string
  focused: boolean
  destroyed: boolean
  debuggerAttached: boolean
  reloadCount: number
  forceReloadCount: number
  closeOpts: unknown[]
}

function createHarness() {
  const sent: Array<{ channel: string; payload: unknown }> = []
  const viewOps: string[] = []
  const created: FakeTabHarness[] = []
  let rendererFocusCount = 0

  const win = {
    isDestroyed: () => false,
    contentView: {
      addChildView: (view: { __id?: string }) => viewOps.push(`addChildView:${view.__id}`),
      removeChildView: (view: { __id?: string }) => viewOps.push(`removeChildView:${view.__id}`),
    },
    webContents: {
      getZoomFactor: () => 1,
      send: (channel: string, payload: unknown) => sent.push({ channel, payload }),
      focus: () => {
        rendererFocusCount++
      },
    },
  } as unknown as BrowserWindow

  const manager = new BrowserManager(() => {}, {
    configurePartition: () => {},
    createTab: (opts, hooks) => {
      const ee = new EventEmitter()
      const ops: string[] = []
      const state: FakeTabHarness = {
        tab: undefined as unknown as ManagedTab,
        ops,
        url: "",
        title: "Title",
        focused: false,
        destroyed: false,
        debuggerAttached: false,
        reloadCount: 0,
        forceReloadCount: 0,
        closeOpts: [],
      }
      const wc = Object.assign(ee, {
        isDestroyed: () => state.destroyed,
        isFocused: () => state.focused,
        getURL: () => state.url,
        getTitle: () => state.title,
        navigationHistory: {
          canGoBack: () => false,
          canGoForward: () => false,
          goBack: () => {},
          goForward: () => {},
        },
        loadURL: async (next: string) => {
          state.url = next
          ee.emit("did-finish-load")
        },
        reload: () => {
          state.reloadCount++
        },
        reloadIgnoringCache: () => {
          state.forceReloadCount++
        },
        focus: () => {
          state.focused = true
        },
        close: (closeOpt?: unknown) => {
          state.closeOpts.push(closeOpt)
          state.destroyed = true
          ee.emit("destroyed")
        },
        capturePage: async () => ({
          toPNG: () => makePng(320, 240),
        }),
        executeJavaScript: async () => "ok",
        setBackgroundThrottling: () => {},
        debugger: {
          isAttached: () => state.debuggerAttached,
          attach: () => {
            state.debuggerAttached = true
          },
          detach: () => {
            state.debuggerAttached = false
          },
          on: () => {},
          off: () => {},
          sendCommand: async (method: string, params?: Record<string, unknown>) => {
            if (method === "Accessibility.getFullAXTree") {
              return {
                nodes: [
                  {
                    nodeId: "1",
                    backendDOMNodeId: 101,
                    role: { value: "button" },
                    name: { value: "Submit" },
                  },
                ],
              }
            }
            if (method === "Runtime.evaluate") {
              const expr = String(params?.expression ?? "")
              if (expr.includes("querySelector") || expr.includes("landed")) return { result: { objectId: "obj-1" } }
              return { result: { type: "number", value: 42 } }
            }
            if (method === "DOM.resolveNode") return { object: { objectId: "obj-1" } }
            if (method === "Runtime.callFunctionOn") {
              if (!params?.returnByValue) return { result: { objectId: "obj-1" } }
              const landed = String(params.functionDeclaration).includes("this.landed")
              return { result: { value: landed ? "hit" : { x: 10, y: 20, reachable: true } } }
            }
            return {}
          },
        },
      }) as unknown as WebContents

      const view = {
        __id: opts.id,
        webContents: wc,
        setBounds: (b: BrowserBounds) => {
          const entry = `setBounds:${opts.id}:${b.x},${b.y},${b.width},${b.height}`
          ops.push(entry)
          viewOps.push(entry)
        },
        setVisible: (v: boolean) => {
          const entry = `setVisible:${opts.id}:${v}`
          ops.push(entry)
          viewOps.push(entry)
        },
      } as unknown as WebContentsView

      const tab: ManagedTab = {
        id: opts.id,
        view,
        webContents: wc,
        refs: new Map(),
        ...(opts.panelKey ? { panelKey: opts.panelKey } : {}),
        ...(opts.taskId ? { taskId: opts.taskId } : {}),
        owner: opts.owner,
        visible: false,
        revealed: Boolean(opts.panelKey),
        bounds: { x: 0, y: 0, width: 0, height: 0 },
        loading: false,
      }
      wc.once("destroyed", () => hooks.onDestroyed(tab))
      ;(state as { tab: ManagedTab }).tab = tab
      created.push(state)
      return tab
    },
  })

  manager.setWindow(win, "http://127.0.0.1:7890")
  return {
    manager,
    sent,
    viewOps,
    created,
    rendererFocusCount: () => rendererFocusCount,
  }
}

describe("BrowserManager", () => {
  test("sets bounds before addChildView and setVisible(true), and skips duplicate identical setBounds", async () => {
    const h = createHarness()
    const info = await h.manager.attachPanelTab({ panelKey: "t1:tab1", taskId: "t1", url: "https://example.com" })

    expect(h.viewOps, "a hidden tab stays in the window, or Linux drops its input").toEqual([
      `setVisible:${info.id}:false`,
      `addChildView:${info.id}`,
    ])
    h.viewOps.length = 0
    h.manager.setBounds(info.id, { x: 800, y: 40, width: 500, height: 700 })
    expect(h.viewOps).toEqual([
      `setBounds:${info.id}:800,40,500,700`,
      `addChildView:${info.id}`,
      `setVisible:${info.id}:true`,
    ])

    h.viewOps.length = 0
    h.manager.setBounds(info.id, { x: 800, y: 40, width: 500, height: 700 })
    expect(h.viewOps).toEqual([])

    h.manager.setVisible(info.id, false)
    expect(h.viewOps).toEqual([`setVisible:${info.id}:false`])

    h.viewOps.length = 0
    h.manager.setVisible(info.id, true)
    expect(h.viewOps).toEqual([
      `setBounds:${info.id}:800,40,500,700`,
      `addChildView:${info.id}`,
      `setVisible:${info.id}:true`,
    ])
  })

  test("scopes tab resolution strictly per task and never hijacks another task's active tab", async () => {
    const h = createHarness()
    const a = await h.manager.navigate({ taskId: "task-a", url: "https://a.example.com" })
    const b = await h.manager.navigate({ taskId: "task-b", url: "https://b.example.com" })

    expect(a.id).not.toBe(b.id)
    expect(h.created[0]!.url).toBe("https://a.example.com/")
    expect(h.created[1]!.url).toBe("https://b.example.com/")

    await expect(h.manager.snap({ taskId: "task-c" })).rejects.toThrow(/TAB_NOT_FOUND/)
    await expect(h.manager.eval({ taskId: "task-c", expr: "1+1" })).rejects.toThrow(/TAB_NOT_FOUND/)
    expect(() => h.manager.closeTab(undefined, "task-c")).toThrow(/TAB_NOT_FOUND/)
    expect(() => h.manager.focusTab(undefined, "task-c")).toThrow(/TAB_NOT_FOUND/)

    expect(h.manager.listTabs("task-a").activeTabId).toBe(a.id)
    expect(h.manager.listTabs("task-c")).toEqual({ tabs: [], activeTabId: null })

    expect(h.manager.focusTab(undefined, "task-a").id).toBe(a.id)
    expect(h.manager.closeTab(undefined, "task-a")).toEqual({ closed: true, id: a.id })
    expect(h.manager.listTabs("task-b").tabs.map((t) => t.id)).toEqual([b.id])
  })

  test("adopts an unadopted agent tab for the same task on attachPanelTab instead of duplicating", async () => {
    const h = createHarness()
    const agentTab = await h.manager.newTab({ taskId: "t1", url: "http://localhost:3000" })
    const attached = await h.manager.attachPanelTab({
      panelKey: "t1:browser-1",
      taskId: "t1",
      url: "http://localhost:3000",
    })

    expect(attached.id).toBe(agentTab.id)
    expect(attached.panelKey).toBe("t1:browser-1")
    expect(h.created).toHaveLength(1)
  })

  test("auto-reveals once on non-background newTab/nav and stays silent on background or renderer nav", async () => {
    const h = createHarness()
    const tab1 = await h.manager.newTab({ taskId: "t1", url: "https://example.com" })
    await h.manager.navigate({ taskId: "t1", url: "https://example.com/next" })

    const revealsForT1 = h.sent.filter(
      (m) => m.channel === "rove-browser:reveal" && (m.payload as BrowserTabInfo).taskId === "t1",
    )
    expect(revealsForT1).toHaveLength(1)
    expect((revealsForT1[0]!.payload as BrowserTabInfo).id).toBe(tab1.id)

    await h.manager.newTab({ taskId: "t2", url: "https://example.org", background: true })
    expect(
      h.sent.filter((m) => m.channel === "rove-browser:reveal" && (m.payload as BrowserTabInfo).taskId === "t2"),
    ).toHaveLength(0)

    await h.manager.navigate({ taskId: "t2", url: "https://example.org/visible" })
    expect(
      h.sent.filter((m) => m.channel === "rove-browser:reveal" && (m.payload as BrowserTabInfo).taskId === "t2"),
    ).toHaveLength(1)

    const actionCountBefore = h.sent.filter((m) => m.channel === "rove-browser:action").length
    await h.manager.navigate({ id: tab1.id, url: "https://example.com/human", origin: "renderer" })
    expect(h.sent.filter((m) => m.channel === "rove-browser:action").length).toBe(actionCountBefore)
  })

  test("enforces OWNER_HUMAN on mutating agent actions unless force is true, while allowing read-only and renderer nav", async () => {
    const h = createHarness()
    const tab = await h.manager.attachPanelTab({ panelKey: "t1:p1", taskId: "t1", url: "https://example.com" })
    expect(tab.owner).toBe("human")

    await expect(h.manager.navigate({ taskId: "t1", url: "https://other.example.com" })).rejects.toThrow(
      /^OWNER_HUMAN:/,
    )
    await expect(h.manager.eval({ taskId: "t1", expr: "document.title" })).rejects.toThrow(/^OWNER_HUMAN:/)
    await expect(h.manager.batch({ taskId: "t1", steps: [{ action: "click", selector: "#btn" }] })).rejects.toThrow(
      /^OWNER_HUMAN:/,
    )

    await expect(
      h.manager.navigate({ id: tab.id, url: "https://user.example.com", origin: "renderer" }),
    ).resolves.toMatchObject({
      id: tab.id,
    })
    await expect(h.manager.snap({ taskId: "t1" })).resolves.toMatchObject({ id: tab.id })
    await expect(h.manager.batch({ taskId: "t1", steps: [{ action: "snap" }] })).resolves.toMatchObject({ ok: true })
    await expect(
      h.manager.navigate({ taskId: "t1", url: "https://forced.example.com", force: true }),
    ).resolves.toMatchObject({ id: tab.id })
  })

  test("a tab the person takes while the pointer is on its way to a button does not get the click", async () => {
    const h = createHarness()
    const tab = await h.manager.newTab({ taskId: "t1", url: "https://example.com" })
    const made = (h.created[0] as unknown as { tab: ManagedTab }).tab
    const input: string[] = []
    const wire = made.webContents.debugger
    const send = wire.sendCommand.bind(wire)
    wire.sendCommand = async (method: string, params?: Record<string, unknown>) => {
      if (method.startsWith("Input.")) input.push(method)
      return send(method, params)
    }
    made.visible = true
    made.point = async () => void h.manager.handoffTab({ id: tab.id, owner: "human" })
    const click = { action: "click", selector: "#go" } as const

    await expect(h.manager.batch({ taskId: "t1", steps: [click] })).rejects.toThrow(/^OWNER_HUMAN:/)
    expect(input, "nothing reached the page").toEqual([])

    await expect(h.manager.batch({ taskId: "t1", steps: [click], force: true })).resolves.toMatchObject({ ok: true })
    expect(input).toContain("Input.dispatchMouseEvent")
  })

  test("emits rove-browser:action for agent actions and supports screenshot writing PNG with dimensions", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-desktop-shot-"))
    dirs.push(dir)
    const out = join(dir, "capture.png")
    const h = createHarness()

    const tab = await h.manager.newTab({ taskId: "t1", url: "https://example.com" })
    await h.manager.batch({
      taskId: "t1",
      steps: [
        { action: "click", selector: "#go" },
        { action: "type", selector: "#name", text: "secret" },
        { action: "press", key: "Enter" },
        { action: "scroll", y: 200 },
        { action: "eval", expr: "1 + 1" },
      ],
    })
    const shot = await h.manager.screenshot({ taskId: "t1", out })

    expect(shot).toMatchObject({ id: tab.id, path: out, width: 320, height: 240 })
    expect(existsSync(out)).toBe(true)
    expect(readFileSync(out).subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]))

    const actions = h.sent
      .filter((m) => m.channel === "rove-browser:action")
      .map((m) => m.payload as BrowserActionEvent)
    expect(actions.map((a) => a.action)).toEqual(["nav", "click", "type", "press", "scroll", "eval", "screenshot"])
    expect(actions.every((a) => a.id === tab.id && a.taskId === "t1" && typeof a.at === "number")).toBe(true)
    expect(actions.find((a) => a.action === "type")?.detail).toBe("#name")
  })

  test("routes focused WebContentsView reload/close shortcuts, restores renderer focus, and cleans up reliably", async () => {
    const h = createHarness()
    const tab = await h.manager.attachPanelTab({ panelKey: "t1:p1", taskId: "t1", url: "https://example.com" })
    h.manager.setBounds(tab.id, { x: 500, y: 40, width: 600, height: 700 })

    expect(h.manager.reloadFocusedTab(false)).toBe(false)
    expect(h.manager.closeFocusedTab()).toBe(false)

    h.created[0]!.focused = true
    h.created[0]!.debuggerAttached = true
    expect(h.manager.reloadFocusedTab(false)).toBe(true)
    expect(h.manager.reloadFocusedTab(true)).toBe(true)
    expect(h.created[0]!.reloadCount).toBe(1)
    expect(h.created[0]!.forceReloadCount).toBe(1)

    expect(h.manager.closeFocusedTab()).toBe(true)
    expect(h.created[0]!.debuggerAttached).toBe(false)
    expect(h.created[0]!.closeOpts).toEqual([{ waitForBeforeUnload: false }])
    expect(h.rendererFocusCount()).toBe(1)
    expect(h.sent.filter((m) => m.channel === "rove-browser:closed")).toEqual([
      { channel: "rove-browser:closed", payload: { id: tab.id, panelKey: "t1:p1", taskId: "t1" } },
    ])

    expect(h.manager.closeByPanelKey("t1:p1")).toBe(false)
    expect(h.sent.filter((m) => m.channel === "rove-browser:closed")).toHaveLength(1)
  })
})
