import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { PANEL_SHOW_VERB } from "@sma1lboy/rove-api/cli/api/handlers/session/handlers-panel.ts"
import { limitFiles } from "@sma1lboy/rove-api/cli/api/runtime/file-limit.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { FakeClient, expectApiError, stubRuntime } from "./api-handler-fixtures.ts"

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("viewers", () => {
  it("asks the daemon for every viewer, or one task's, and returns the answer as is", async () => {
    const reply = { viewers: [{ viewer: "bridge-1", surface: "web", taskId: "t9", panel: true, local: true }] }
    const client = new FakeClient({ "ui.viewers": () => reply })
    expect(await invokeVerb("viewers", [], { client, runtime: stubRuntime() })).toEqual(reply)
    await invokeVerb("viewers", ["--task-id", "t9"], { client, runtime: stubRuntime() })
    expect(client.requests.map((r) => r.payload)).toEqual([{}, { taskId: "t9" }])
  })
})

describe("panel-show", () => {
  beforeEach(() => {
    vi.stubEnv("ROVE_TASK_ID", "env-task")
  })

  it("defaults the task to $ROVE_TASK_ID and sends only the flags it was given", async () => {
    const client = new FakeClient({ "panel.show": () => ({ shown: 1, remembered: 1, viewers: [] }) })
    await invokeVerb("panel-show", ["--view", "files", "--path", "src/a.ts"], { client, runtime: stubRuntime() })
    expect(client.requestNames).toEqual(["panel.show"])
    expect(client.requests[0].payload).toEqual({ taskId: "env-task", view: "files", path: "src/a.ts" })
  })

  it("an explicit --task-id wins, and a browser view carries its url", async () => {
    const client = new FakeClient({ "panel.show": () => ({ shown: 0, remembered: 0, viewers: [] }) })
    await invokeVerb("panel-show", ["--task-id", "t9", "--view", "browser", "--url", "https://example.com"], {
      client,
      runtime: stubRuntime(),
    })
    expect(client.requests[0].payload).toEqual({ taskId: "t9", view: "browser", url: "https://example.com" })
  })

  it("with no task named, no $ROVE_TASK_ID and no active task it says so before any RPC", async () => {
    vi.stubEnv("ROVE_TASK_ID", "")
    const client = new FakeClient({ "task.active": () => ({ activeTaskId: null }) })
    await expectApiError(
      () => invokeVerb("panel-show", ["--view", "diff"], { client, runtime: stubRuntime() }),
      "MISSING_TARGET",
    )
    expect(client.requestNames).not.toContain("panel.show")
  })

  it("rejects a view that is not browser, files or diff before any RPC", async () => {
    const client = new FakeClient()
    await expectApiError(
      () => invokeVerb("panel-show", ["--view", "pdf"], { client, runtime: stubRuntime() }),
      "BAD_FLAG",
    )
    await expectApiError(() => invokeVerb("panel-show", [], { client, runtime: stubRuntime() }), "MISSING_FLAG")
    expect(client.requestNames).toEqual([])
  })
})

describe("panel-show --view browser --path", () => {
  let base: string
  let worktree: string
  let client: FakeClient

  beforeEach(() => {
    base = realpathSync(mkdtempSync(join(tmpdir(), "rove-panel-page-")))
    worktree = join(base, "tree")
    const files = ["tree/site/index.html", "tree/a.html", "tree/README.md", "tree/.git/x.html", "tree-2/secret.html"]
    for (const file of files) {
      mkdirSync(dirname(join(base, file)), { recursive: true })
      writeFileSync(join(base, file), "<p>hi")
    }
    mkdirSync(join(worktree, "empty"))
    client = new FakeClient({
      "task.get": () => ({ task: { id: "t1", worktreePath: worktree } }),
      "panel.show": () => ({ shown: 1, remembered: 1, viewers: [] }),
    })
  })
  afterEach(() => rmSync(base, { recursive: true, force: true }))

  const show = (...flags: string[]) =>
    invokeVerb("panel-show", ["--task-id", "t1", "--view", "browser", ...flags], { client, runtime: stubRuntime() })
  const showLimited = (view: string, path: string) =>
    invokeVerb("panel-show", ["--task-id", "t1", "--view", view, "--path", path], {
      client,
      runtime: stubRuntime(),
      ...{ caller: { cli: false, insideWorktree: "mcp:standard" } },
    })
  const shown = () => client.requests.filter(({ name }) => name === "panel.show").map(({ payload }) => payload)

  it("shows an HTML file, or a folder's index.html, as a file of the session", async () => {
    for (const path of ["a.html", "site", "site/", "./site/index.html"]) await show("--path", path)
    const page = { taskId: "t1", view: "files", path: "site/index.html" }
    expect(shown()).toEqual([{ ...page, path: "a.html" }, page, page, page])
  })

  it("takes an absolute path inside the worktree, however its links are written, in every view", async () => {
    symlinkSync(base, join(base, "alias"))
    const page = join(worktree, "site/index.html")
    const aliased = join(base, "alias/tree")
    for (const path of [page, join(aliased, "site/index.html"), join(aliased, "site")]) await show("--path", path)
    writeFileSync(join(worktree, "index.html"), "<p>hi")
    await show("--path", worktree)
    for (const view of ["files", "diff"])
      await invokeVerb("panel-show", ["--task-id", "t1", "--view", view, "--path", join(aliased, "README.md")], {
        client,
        runtime: stubRuntime(),
      })
    worktree = aliased
    await show("--path", join(base, "tree/a.html"))
    const file = { taskId: "t1", view: "files", path: "site/index.html" }
    expect(shown()).toEqual([
      file,
      file,
      file,
      { ...file, path: "index.html" },
      { ...file, path: "README.md" },
      { ...file, view: "diff", path: "README.md" },
      { ...file, path: "a.html" },
    ])
    await expectApiError(
      () =>
        invokeVerb("panel-show", ["--task-id", "t1", "--view", "diff", "--path", join(base, "tree-2/secret.html")], {
          client,
          runtime: stubRuntime(),
        }),
      "BAD_FLAG",
      /relative to the task's worktree/,
    )
  })

  it("keeps a caller that is limited to the worktree inside it, whatever leads out", async () => {
    const limits = limitFiles(PANEL_SHOW_VERB, { view: "files", path: "a.html" }, "mcp:standard")
    expect(limits).toMatchObject({ "inside-worktree": "mcp:standard" })
    symlinkSync(join(base, "tree-2/secret.html"), join(worktree, "link.html"))
    symlinkSync(join(base, "tree-2"), join(worktree, "up"))
    symlinkSync(join(worktree, ".git"), join(worktree, "history"))
    for (const view of ["browser", "files"])
      for (const path of ["../tree-2/secret.html", join(base, "tree-2/secret.html")])
        await expectApiError(() => showLimited(view, path), "BAD_FLAG", /relative to the task's worktree/)
    for (const path of ["link.html", "up/secret.html", ".git/x.html", "history/x.html"])
      await expect(showLimited("browser", path)).rejects.toThrow()
    expect(shown()).toEqual([])
    await showLimited("browser", "a.html")
    expect(shown()).toHaveLength(1)
  })

  it("shows any page or file on the computer where it is, without a copy", async () => {
    mkdirSync(join(base, "report"))
    for (const file of ["index.html", "notes.md"]) writeFileSync(join(base, "report", file), "<p>hi")
    symlinkSync(join(base, "report/index.html"), join(worktree, "link.html"))
    for (const path of [join(base, "report/index.html"), join(base, "report"), "link.html"]) await show("--path", path)
    await invokeVerb("panel-show", ["--task-id", "t1", "--view", "files", "--path", join(base, "report/notes.md")], {
      client,
      runtime: stubRuntime(),
    })
    const page = { taskId: "t1", view: "files", path: join(base, "report/index.html") }
    expect(shown()).toEqual([
      page,
      page,
      { ...page, path: "link.html" },
      { ...page, path: join(base, "report/notes.md") },
    ])
    for (const path of [join(base, "report/gone.html"), "%2e%2e/tree-2/secret.html"])
      await expectApiError(() => show("--path", path), "NOT_FOUND", /does not exist/)
    await expectApiError(() => show("--path", "../report/index.html"), "BAD_FLAG", /relative to the task's worktree/)
  })

  it("says what is missing: the file, the index.html, or the choice between an address and a file", async () => {
    await expectApiError(() => show("--path", "gone.html"), "NOT_FOUND", "gone.html does not exist")
    for (const path of ["empty", "gone", "README.md", "."])
      await expectApiError(
        () => show("--path", path),
        "NOT_FOUND",
        `${path} is not an HTML file, nor a folder with an index.html`,
      )
    await expectApiError(() => show("--path", "a.html", "--url", "http://localhost:1/"), "BAD_FLAG", /not both/)
    expect(shown()).toEqual([])
  })
})
