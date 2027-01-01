import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { DaemonHandlerContext } from "@sma1lboy/rove-daemon/daemon/runtime/server.ts"
import { RowStatusStore } from "@sma1lboy/rove-daemon/daemon/stores/row-status-store.ts"
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest"
import { TASK, dispatch, fakeCtx } from "./handler-test-context.ts"

interface Reply {
  note: string
  shown: number
  phones: number
  remembered: number
  viewers: Array<Record<string, unknown>>
  url?: { reachable: boolean; frameable: boolean; via?: "proxy" | "native"; iframeBlocked?: boolean; reason?: string }
}

const stores: RowStatusStore[] = []
afterEach(() => {
  for (const store of stores.splice(0)) store.close()
})

function harness() {
  const { ctx, rec } = fakeCtx({ getTask: (id: string) => (id === "t1" ? TASK : undefined) })
  const store = new RowStatusStore({
    bus: { publish: () => {}, onPublish: () => () => {}, snapshot: () => [] },
    listSessions: async () => null,
    readEpisode: async () => undefined,
    anyGui: () => false,
  })
  stores.push(store)
  const withStore: DaemonHandlerContext = { ...ctx, rowStatus: store }
  return { ctx: withStore, rec, store }
}

const web = (
  store: RowStatusStore,
  clientId: number,
  viewer: string,
  taskId: string,
  fields: Record<string, unknown>,
) => dispatch("ui.viewing", { viewer, taskId, ...fields }, { ...fakeCtx().ctx, clientId, rowStatus: store })

describe("viewers", () => {
  it("a TUI is a local screen without a panel; a client that sends no fields still registers", async () => {
    const { ctx, store } = harness()
    store.setViewing(3, "", "t1", "tab-1")
    await dispatch("ui.viewing", { viewer: "bridge-9", taskId: "t1" }, ctx)
    const { viewers } = (await dispatch("ui.viewers", {}, ctx)) as Reply
    expect(viewers).toEqual([
      { viewer: "tui-3", taskId: "t1", tabId: "tab-1", surface: "tui", panel: false, local: true },
      { viewer: "bridge-9", taskId: "t1", surface: "web", panel: false, local: false },
    ])
  })

  it("keeps the layout a web page reported, drops a panel claim from a phone, and filters by task", async () => {
    const { ctx, store } = harness()
    await dispatch(
      "ui.viewing",
      { viewer: "bridge-1", taskId: "t1", surface: "web", local: true, panel: true, panelOpen: false, narrow: false },
      ctx,
    )
    await dispatch("ui.viewing", { viewer: "bridge-2", taskId: "t1", surface: "phone", local: false, panel: true }, ctx)
    await web(store, 8, "bridge-3", "other", { surface: "web", local: true, panel: true })
    const forT1 = ((await dispatch("ui.viewers", { taskId: "t1" }, ctx)) as Reply).viewers
    expect(forT1).toEqual([
      { viewer: "bridge-1", taskId: "t1", surface: "web", panel: true, panelOpen: false, narrow: false, local: true },
      { viewer: "bridge-2", taskId: "t1", surface: "phone", panel: false, local: false },
    ])
    expect(((await dispatch("ui.viewers", {}, ctx)) as Reply).viewers).toHaveLength(3)
  })

  it("a screen that shows no task, or whose connection closed, is gone", async () => {
    const { ctx, store } = harness()
    await dispatch("ui.viewing", { viewer: "bridge-1", taskId: "t1", surface: "web", local: true }, ctx)
    await web(store, 8, "bridge-2", "t1", { surface: "web", local: true })
    await dispatch("ui.viewing", { viewer: "bridge-1", taskId: null }, ctx)
    store.dropClient(8)
    expect(((await dispatch("ui.viewers", {}, ctx)) as Reply).viewers).toEqual([])
  })
})

describe("panel.show", () => {
  it("broadcasts the view, and counts the pages that open it now and the ones that remember it", async () => {
    const { ctx, rec, store } = harness()
    await dispatch("ui.viewing", { viewer: "bridge-1", taskId: "t1", surface: "web", local: true, panel: true }, ctx)
    await web(store, 8, "bridge-2", "t1", { surface: "web", local: true, panel: false, narrow: true })
    await web(store, 9, "bridge-3", "other", { surface: "web", local: true, panel: true })
    store.setViewing(4, "", "t1", null)
    const before = Date.now()
    const reply = (await dispatch("panel.show", { taskId: "t1", view: "files", path: "src/./a.ts" }, ctx)) as Reply
    expect(reply.shown).toBe(1)
    expect(reply.remembered).toBe(3)
    expect(reply.viewers.map((v) => v.viewer)).toEqual(["bridge-1", "bridge-2", "tui-4"])
    expect(reply.url).toBeUndefined()
    const event = rec.published.find((e) => e.channel === "panel.show")?.payload as Record<string, unknown>
    expect(event).toMatchObject({ taskId: "t1", view: "files", path: "src/a.ts" })
    expect(event.at as number).toBeGreaterThanOrEqual(before)
  })

  it("says which screens have the panel open after it acted, not before", async () => {
    const { ctx, store } = harness()
    const page = { surface: "web", local: true, panel: true, panelOpen: false }
    await web(store, 8, "bridge-1", "t1", page)
    await web(store, 9, "bridge-2", "t1", { ...page, panelClosed: ["browser"] })
    await web(store, 10, "bridge-3", "t1", {
      surface: "web",
      local: true,
      panel: false,
      panelOpen: false,
      narrow: true,
    })
    await web(store, 11, "bridge-4", "t1", { surface: "phone", local: false, panelOpen: false })
    store.setViewing(4, "", "t1", null)
    const show = async (payload: object) => (await dispatch("panel.show", { taskId: "t1", ...payload }, ctx)) as Reply
    const reply = await show({ view: "browser", url: "http://localhost:3000/" })
    expect(reply.viewers.map((v) => v.panelOpen)).toEqual([true, false, false, false, undefined])
    expect(reply).toMatchObject({ shown: 1, note: expect.stringMatching(/^open/) })
    expect((await show({ view: "diff" })).shown).toBe(2)

    store.dropClient(8)
    const closed = await show({ view: "browser", url: "http://localhost:3000/" })
    expect(closed).toMatchObject({ shown: 0, note: expect.stringContaining("the person closed this view") })
  })

  describe("a session nobody is looking at", () => {
    const page = { surface: "web", local: true, panel: true, panelOpen: false }
    const phone = { surface: "web", local: false, panel: false, panelOpen: false, narrow: true }
    const shows = (rec: ReturnType<typeof harness>["rec"]) =>
      rec.published.filter((e) => e.channel === "panel.show").map((e) => e.payload as Record<string, unknown>)

    function atHome() {
      const homeDir = mkdtempSync(join(tmpdir(), "rove-kept-panel-"))
      onTestFinished(() => rmSync(homeDir, { recursive: true, force: true }))
      return () => {
        const { ctx, rec, store } = harness()
        const here: DaemonHandlerContext = { ...ctx, daemon: { ...ctx.daemon, homeDir } }
        const look = (clientId: number, taskId: string, fields: object = page) =>
          dispatch("ui.viewing", { viewer: `bridge-${clientId}`, taskId, ...fields }, { ...here, clientId })
        const show = async (url: string) =>
          (await dispatch("panel.show", { taskId: "t1", view: "browser", url }, here)) as Reply
        return { rec, store, look, show }
      }
    }

    it.each([
      ["no Rove Web open", []],
      ["one open on another session", ["other"]],
    ])("keeps the page and opens it when the person comes, with %s", async (_, elsewhere) => {
      const daemon = atHome()()
      for (const taskId of elsewhere) await daemon.look(8, taskId)
      const reply = await daemon.show("http://localhost:3000/a")
      expect(reply).toMatchObject({ shown: 0, remembered: elsewhere.length })
      expect(reply.note).toContain("opens when the person looks at this session")
      expect(shows(daemon.rec)).toHaveLength(1)

      await daemon.look(8, "other")
      await daemon.look(12, "t1", { surface: "phone", local: false })
      expect(shows(daemon.rec)).toHaveLength(1)
      await daemon.look(8, "t1")
      expect(shows(daemon.rec)[1]).toMatchObject({ taskId: "t1", view: "browser", url: "http://localhost:3000/a" })
      await daemon.look(8, "other")
      await daemon.look(8, "t1")
      expect(shows(daemon.rec)).toHaveLength(2)
    })

    it("hands the page to a phone that comes later, once, and still opens it on the computer after that", async () => {
      const daemon = atHome()()
      await daemon.show("http://localhost:3000/a")
      for (const taskId of ["other", "t1", "other", "t1"]) await daemon.look(12, taskId, phone)
      expect(shows(daemon.rec).map((p) => p.url)).toEqual(["http://localhost:3000/a", "http://localhost:3000/a"])
      expect(shows(daemon.rec)[1]).not.toHaveProperty("onPhone")
      await daemon.look(8, "t1")
      expect(shows(daemon.rec)).toHaveLength(3)
    })

    it("a phone with the session open is told of as a phone, and counted apart from the pages that open it", async () => {
      const daemon = atHome()()
      await daemon.look(12, "t1", phone)
      const target = { taskId: "t1", view: "browser", url: "http://localhost:3000/a" }
      const alone = await daemon.show("http://localhost:3000/a")
      expect(alone).toMatchObject({ target, shown: 0, phones: 1 })
      expect(alone.note).toMatch(/open on a phone.*one tap/)
      expect(alone.note).not.toMatch(/side panel|Rove Web|nobody/i)
      await daemon.look(12, "t1", { ...phone, panelOpen: true })
      expect(shows(daemon.rec)).toHaveLength(1)

      await daemon.look(8, "t1")
      expect(shows(daemon.rec)).toHaveLength(2)
      const both = await daemon.show("http://localhost:3000/b")
      expect(both).toMatchObject({ shown: 1, phones: 1 })
      expect(both.note).toMatch(/^open in the side panel.*open on a phone/)
      await daemon.look(8, "t1", { ...page, panelClosed: ["browser"] })
      const closed = await daemon.show("http://localhost:3000/c")
      expect(closed).toMatchObject({ shown: 0, phones: 1 })
      expect(closed.note).toMatch(/the person closed this view.*open on a phone/)
    })

    it("keeps the latest page of the session over a restart of the daemon", async () => {
      const start = atHome()
      const before = start()
      await before.show("http://localhost:3000/a")
      await before.show("http://localhost:3000/b")
      const after = start()
      await after.look(8, "t1")
      expect(shows(after.rec).map((p) => p.url)).toEqual(["http://localhost:3000/b"])
    })
  })

  it("a localhost page is unreachable while any viewing page is remote", async () => {
    const { ctx, store } = harness()
    const show = async () =>
      ((await dispatch("panel.show", { taskId: "t1", view: "browser", url: "http://localhost:3000/x" }, ctx)) as Reply)
        .url
    expect(await show()).toEqual({ reachable: true, frameable: true })
    await dispatch("ui.viewing", { viewer: "bridge-1", taskId: "t1", surface: "web", local: false, panel: true }, ctx)
    expect(await show()).toMatchObject({ reachable: false, frameable: false })
    await web(store, 8, "bridge-2", "t1", { surface: "web", local: true, panel: true })
    expect(await show()).toMatchObject({ reachable: false })
    store.dropClient(7)
    expect(await show()).toEqual({ reachable: true, frameable: true })
  })

  it("a page on this computer or its network is reachable via proxy when remote viewers support localProxy", async () => {
    const { ctx } = harness()
    await dispatch(
      "ui.viewing",
      { viewer: "bridge-1", taskId: "t1", surface: "web", local: false, panel: true, localProxy: true },
      ctx,
    )
    const httpReply = (await dispatch(
      "panel.show",
      { taskId: "t1", view: "browser", url: "http://localhost:5173/app" },
      ctx,
    )) as Reply
    expect(httpReply.url).toEqual({ reachable: true, frameable: true, via: "proxy" })

    const show = async (url: string) =>
      ((await dispatch("panel.show", { taskId: "t1", view: "browser", url }, ctx)) as Reply).url
    for (const url of [
      "https://localhost:5173/",
      "http://192.168.1.20:8080/",
      "https://10.0.0.5/",
      "http://nas.local/",
    ])
      expect(await show(url), url).toEqual({ reachable: true, frameable: true, via: "proxy" })
    expect(await show("http://169.254.169.254/")).toMatchObject({ frameable: false })
  })

  it("a localhost page of a session whose files are on another computer is never this computer's own", async () => {
    const { ctx, store } = harness()
    const task = { ...TASK, workspace: { backend: "remote" } }
    const there = { ...ctx, orch: { ...ctx.orch, getTask: () => task } } as unknown as DaemonHandlerContext
    const show = async () =>
      ((await dispatch("panel.show", { taskId: "t1", view: "browser", url: "http://localhost:5173/" }, there)) as Reply)
        .url
    await web(store, 8, "bridge-1", "t1", { surface: "web", local: true, panel: true, localProxy: true })
    expect(await show()).toEqual({ reachable: true, frameable: true, via: "proxy" })
    await web(store, 8, "bridge-1", "t1", { surface: "web", local: true, panel: true })
    expect(await show()).toMatchObject({ reachable: false })
  })

  it("an external page is frameable via native when a Rove Desktop viewer is connected", async () => {
    const { ctx, store } = harness()
    await dispatch(
      "ui.viewing",
      { viewer: "bridge-1", taskId: "t1", surface: "web", local: true, panel: true, nativeBrowser: true },
      ctx,
    )
    const desktopOnly = (await dispatch(
      "panel.show",
      { taskId: "t1", view: "browser", url: "https://github.com/Sma1lboy/rove" },
      ctx,
    )) as Reply
    expect(desktopOnly.url).toEqual({ reachable: true, frameable: true, via: "native" })

    await web(store, 8, "bridge-2", "t1", { surface: "web", local: true, panel: true })
    const mixed = (await dispatch(
      "panel.show",
      { taskId: "t1", view: "browser", url: "http://example.com/" },
      ctx,
    )) as Reply
    expect(mixed.url).toMatchObject({ reachable: true, frameable: true, via: "native", iframeBlocked: true })
  })

  it("clamps nativeBrowser on remote or phone viewers", async () => {
    const { ctx, store } = harness()
    await dispatch(
      "ui.viewing",
      {
        viewer: "bridge-1",
        taskId: "t1",
        surface: "web",
        local: false,
        panel: true,
        nativeBrowser: true,
        localProxy: true,
      },
      ctx,
    )
    await web(store, 8, "bridge-2", "t1", { surface: "phone", local: true, nativeBrowser: true, localProxy: true })
    const viewers = ((await dispatch("ui.viewers", { taskId: "t1" }, ctx)) as Reply).viewers
    expect(viewers).toEqual([
      { viewer: "bridge-1", taskId: "t1", surface: "web", panel: true, local: false, localProxy: true },
      { viewer: "bridge-2", taskId: "t1", surface: "phone", panel: false, local: true },
    ])
  })

  it("an https page at a link-local address is refused before any connection", async () => {
    const { ctx } = harness()
    const reply = (await dispatch(
      "panel.show",
      { taskId: "t1", view: "browser", url: "https://169.254.169.254/" },
      ctx,
    )) as Reply
    expect(reply.url).toMatchObject({ reachable: false, frameable: false })
    expect(reply.url?.reason).toMatch(/refused.*169\.254\.169\.254/)
  })

  it("plain http is framed for localhost only", async () => {
    const { ctx } = harness()
    const reply = (await dispatch(
      "panel.show",
      { taskId: "t1", view: "browser", url: "http://example.com/" },
      ctx,
    )) as Reply
    expect(reply.url).toMatchObject({ frameable: false })
  })

  it.each([
    [{ view: "browser", url: "ftp://example.com" }, /http\(s\)/],
    [{ view: "browser", url: "javascript:alert(1)" }, /http\(s\)/],
    [{ view: "files", path: "../secrets" }, /without `\.\.`/],
    [{ view: "files", path: "a/../../b" }, /without `\.\.`/],
    [{ view: "diff", path: "/etc/passwd" }, /relative/],
    [{ view: "pdf" }, /view must be one of/],
    [{ view: "files", url: "https://example.com" }, /browser view only/],
    [{ view: "browser", path: "a.ts" }, /files and diff/],
  ])("refuses %j", async (payload, message) => {
    const { ctx, rec } = harness()
    await expect(dispatch("panel.show", { taskId: "t1", ...payload }, ctx)).rejects.toThrow(message)
    expect(rec.published).toEqual([])
  })

  it("a file shown in Files is pushed again as a reload when it changes on disk", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-panel-"))
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
    writeFileSync(join(dir, "report.html"), "<p>one</p>")
    const { ctx, rec } = fakeCtx({
      getTask: (id: string) => (id === "t1" ? { ...TASK, worktreePath: dir } : undefined),
    })
    await dispatch("panel.show", { taskId: "t1", view: "files", path: "report.html" }, ctx)
    const shows = () => rec.published.filter((e) => e.channel === "panel.show").map((e) => e.payload)
    writeFileSync(join(dir, "report.html"), "<p>changed</p>")
    await vi.waitFor(() => expect(shows().length).toBeGreaterThan(1), { timeout: 3000 })
    expect(shows()[1]).toMatchObject({ taskId: "t1", view: "files", path: "report.html", reload: true })
    await dispatch("panel.show", { taskId: "t1", view: "diff" }, ctx)
  })

  it("a file of an ssh session is not reloaded for a change at the same path on this computer", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-panel-"))
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
    const repos: Record<string, string> = { far: "ssh://dev@far.test/srv", near: "/repo" }
    const { ctx, rec } = fakeCtx({
      getTask: (id: string) => (repos[id] ? { ...TASK, id, repo: repos[id], worktreePath: dir } : undefined),
    })
    writeFileSync(join(dir, "report.html"), "<p>one</p>")
    for (const taskId of ["far", "near"])
      await dispatch("panel.show", { taskId, view: "files", path: "report.html" }, ctx)
    const reloads = () =>
      rec.published.map((e) => e.payload as { taskId: string; reload?: true }).filter((shown) => shown.reload)
    writeFileSync(join(dir, "report.html"), "<p>changed</p>")
    await vi.waitFor(() => expect(reloads().length).toBeGreaterThan(0), { timeout: 3000 })
    expect(new Set(reloads().map((shown) => shown.taskId))).toEqual(new Set(["near"]))
    await dispatch("panel.show", { taskId: "near", view: "diff" }, ctx)
  })

  it("an unknown task is an error", async () => {
    const { ctx } = harness()
    await expect(dispatch("panel.show", { taskId: "nope", view: "diff" }, ctx)).rejects.toThrow(/task not found/)
  })
})
