import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { type Server, createServer } from "node:net"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { normalizeWebArgv } from "@sma1lboy/rove-api/cli/api/handlers/session/handlers-web.ts"
import { defaultDesktopBrowserSocketPath } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import { afterEach, describe, expect, it, vi } from "vitest"
import { FakeClient, expectApiError, stubRuntime } from "./api-handler-fixtures.ts"

const dirs: string[] = []
const servers: Server[] = []

async function startFakeDesktopIpc(
  onRequest: (req: { method: string; params: Record<string, unknown> }) => unknown,
): Promise<{ socketPath: string; requests: Array<{ method: string; params: Record<string, unknown> }> }> {
  const dir = mkdtempSync(join(tmpdir(), "rove-api-web-"))
  dirs.push(dir)
  const socketPath = join(dir, "desktop-browser.sock")
  const requests: Array<{ method: string; params: Record<string, unknown> }> = []
  const server = createServer((socket) => {
    socket.setEncoding("utf8")
    let buf = ""
    socket.on("data", (chunk: string) => {
      buf += chunk
      const nl = buf.indexOf("\n")
      if (nl === -1) return
      const req = JSON.parse(buf.slice(0, nl)) as { id: string; method: string; params?: Record<string, unknown> }
      buf = buf.slice(nl + 1)
      const entry = { method: req.method, params: req.params ?? {} }
      requests.push(entry)
      try {
        const result = onRequest(entry)
        socket.write(`${JSON.stringify({ id: req.id, ok: true, result })}\n`)
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        socket.write(`${JSON.stringify({ id: req.id, ok: false, error: { code: "TAB_NOT_FOUND", message: msg } })}\n`)
      }
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject)
    server.listen(socketPath, () => resolve())
  })
  servers.push(server)
  return { socketPath, requests }
}

afterEach(async () => {
  vi.unstubAllEnvs()
  while (servers.length) {
    const s = servers.pop()!
    await new Promise<void>((resolve) => s.close(() => resolve()))
  }
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true })
})

describe("normalizeWebArgv", () => {
  it("rewrites positional subcommands into canonical flags while keeping remaining flags intact", () => {
    expect(normalizeWebArgv(["snap", "--interactive", "--root", "@e3"])).toEqual([
      "--action",
      "snap",
      "--interactive",
      "--root",
      "@e3",
    ])
    expect(normalizeWebArgv(["tab", "handoff", "b-2", "--owner", "human"])).toEqual([
      "--action",
      "tab",
      "--tab-action",
      "handoff",
      "--id",
      "b-2",
      "--owner",
      "human",
    ])
    expect(normalizeWebArgv(["tab", "new", "https://example.com"])).toEqual([
      "--action",
      "tab",
      "--tab-action",
      "new",
      "--url",
      "https://example.com",
    ])
    expect(normalizeWebArgv(["nav", "back", "--id", "b-1"])).toEqual(["--action", "nav", "--go", "back", "--id", "b-1"])
    expect(normalizeWebArgv(["nav", "https://example.com"])).toEqual([
      "--action",
      "nav",
      "--url",
      "https://example.com",
    ])
    expect(normalizeWebArgv(["eval", "document.title"])).toEqual(["--action", "eval", "--expr", "document.title"])
    expect(normalizeWebArgv(["batch", '[{"action":"click","ref":"@e1"}]'])).toEqual([
      "--action",
      "batch",
      "--steps",
      '[{"action":"click","ref":"@e1"}]',
    ])
    expect(normalizeWebArgv(["fetch", "https://api.example.com/me", "--method", "POST"])).toEqual([
      "--action",
      "fetch",
      "--url",
      "https://api.example.com/me",
      "--method",
      "POST",
    ])
    expect(normalizeWebArgv(["handoff", "b-1"])).toEqual(["--action", "handoff", "--id", "b-1"])
    expect(normalizeWebArgv(["screenshot", "/tmp/shot.png", "--id", "b-1"])).toEqual([
      "--action",
      "screenshot",
      "--out",
      "/tmp/shot.png",
      "--id",
      "b-1",
    ])
    expect(normalizeWebArgv(["nav", "http://localhost:3000", "--background", "--force"])).toEqual([
      "--action",
      "nav",
      "--url",
      "http://localhost:3000",
      "--background",
      "--force",
    ])
    expect(normalizeWebArgv(["batch", "--id", "b-1", '[{"action":"click","ref":"@e1"}]'])).toEqual([
      "--action",
      "batch",
      "--steps",
      '[{"action":"click","ref":"@e1"}]',
      "--id",
      "b-1",
    ])
  })
})

describe("rove api web", () => {
  it("dispatches tab, nav, snap, batch, eval, fetch, and handoff over the local desktop IPC socket", async () => {
    const { socketPath, requests } = await startFakeDesktopIpc(({ method, params }) => ({ ok: true, method, params }))
    vi.stubEnv("ROVE_DESKTOP_BROWSER_SOCKET_PATH", socketPath)
    vi.stubEnv("ROVE_TASK_ID", "task-42")
    const deps = { client: null, runtime: stubRuntime() }

    await invokeVerb("web", ["tab", "list"], deps)
    await invokeVerb("web", ["tab", "handoff", "b-3", "--owner", "human", "--reason", "Sign in"], deps)
    await invokeVerb("web", ["nav", "https://github.com/Sma1lboy/rove"], deps)
    await invokeVerb("web", ["snap", "--interactive", "--root", "@e4", "--max-nodes", "50"], deps)
    await invokeVerb("web", ["eval", "document.title"], deps)
    await invokeVerb("web", ["batch", '[{"action":"click","ref":"@e1"}]'], deps)
    await invokeVerb("web", ["fetch", "https://api.example.com/me", "--headers", '{"accept":"application/json"}'], deps)
    await invokeVerb("web", ["handoff", "b-3", "--owner", "agent"], deps)

    expect(requests).toEqual([
      { method: "tab.list", params: { taskId: "task-42" } },
      { method: "tab.handoff", params: { id: "b-3", taskId: "task-42", owner: "human", reason: "Sign in" } },
      { method: "nav", params: { taskId: "task-42", url: "https://github.com/Sma1lboy/rove" } },
      { method: "snap", params: { taskId: "task-42", interactive: true, root: "@e4", maxNodes: 50 } },
      { method: "eval", params: { taskId: "task-42", expr: "document.title", awaitPromise: true } },
      { method: "batch", params: { taskId: "task-42", steps: [{ action: "click", ref: "@e1" }] } },
      {
        method: "fetch",
        params: { taskId: "task-42", url: "https://api.example.com/me", headers: { accept: "application/json" } },
      },
      { method: "tab.handoff", params: { id: "b-3", taskId: "task-42", owner: "agent" } },
    ])
  })

  it("reads batch steps from --steps-file", async () => {
    const { socketPath, requests } = await startFakeDesktopIpc(() => ({ ok: true }))
    const dir = mkdtempSync(join(tmpdir(), "rove-api-web-steps-"))
    dirs.push(dir)
    const stepsFile = join(dir, "steps.json")
    writeFileSync(
      stepsFile,
      JSON.stringify([
        { action: "wait", ms: 10 },
        { action: "snap", interactive: true },
      ]),
    )
    vi.stubEnv("ROVE_DESKTOP_BROWSER_SOCKET_PATH", socketPath)

    await invokeVerb("web", ["batch", "--steps-file", stepsFile], { client: null, runtime: stubRuntime() })
    expect(requests[0]?.params.steps).toEqual([
      { action: "wait", ms: 10 },
      { action: "snap", interactive: true },
    ])
  })

  it("supports screenshot, --background, --force, and optional --id on tab focus and close", async () => {
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47])
    const { socketPath, requests } = await startFakeDesktopIpc(({ method, params }) => {
      if (method === "screenshot" && params.id === "b-b64") {
        return { id: "b-b64", url: "http://localhost:5173/", pngBase64: pngBytes.toString("base64") }
      }
      if (method === "screenshot") {
        return {
          id: "b-1",
          url: "http://localhost:5173/",
          path: params.out ?? "/tmp/default.png",
          width: 800,
          height: 600,
        }
      }
      return { ok: true, method, params }
    })
    const dir = mkdtempSync(join(tmpdir(), "rove-api-web-shot-"))
    dirs.push(dir)
    const outPath = join(dir, "captured.png")
    vi.stubEnv("ROVE_DESKTOP_BROWSER_SOCKET_PATH", socketPath)
    vi.stubEnv("ROVE_TASK_ID", "task-99")
    const deps = { client: null, runtime: stubRuntime() }

    await invokeVerb("web", ["tab", "new", "http://localhost:5173", "--background"], deps)
    await invokeVerb("web", ["tab", "focus"], deps)
    await invokeVerb("web", ["tab", "close"], deps)
    await invokeVerb("web", ["nav", "http://localhost:5173/settings", "--background", "--force"], deps)
    await invokeVerb("web", ["eval", "1+1", "--force"], deps)
    await invokeVerb("web", ["batch", '[{"action":"click","ref":"@e1"}]', "--force"], deps)
    const directShot = await invokeVerb("web", ["screenshot", "/tmp/direct.png"], deps)
    const fallbackShot = (await invokeVerb("web", ["screenshot", outPath, "--id", "b-b64"], deps)) as Record<
      string,
      unknown
    >

    expect(requests).toEqual([
      { method: "tab.new", params: { url: "http://localhost:5173", taskId: "task-99", background: true } },
      { method: "tab.focus", params: { taskId: "task-99" } },
      { method: "tab.close", params: { taskId: "task-99" } },
      {
        method: "nav",
        params: { taskId: "task-99", url: "http://localhost:5173/settings", background: true, force: true },
      },
      { method: "eval", params: { taskId: "task-99", expr: "1+1", awaitPromise: true, force: true } },
      { method: "batch", params: { taskId: "task-99", steps: [{ action: "click", ref: "@e1" }], force: true } },
      { method: "screenshot", params: { taskId: "task-99", out: "/tmp/direct.png" } },
      { method: "screenshot", params: { id: "b-b64", taskId: "task-99", out: outPath } },
    ])
    expect(directShot).toEqual({
      id: "b-1",
      url: "http://localhost:5173/",
      path: "/tmp/direct.png",
      width: 800,
      height: 600,
    })
    expect(fallbackShot).toEqual({ id: "b-b64", url: "http://localhost:5173/", path: outPath })
    expect(existsSync(outPath)).toBe(true)
    expect(readFileSync(outPath)).toEqual(pngBytes)
  })

  it("returns DESKTOP_UNAVAILABLE with panel-show fallback hint when rove-desktop is not listening", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-api-web-absent-"))
    dirs.push(dir)
    vi.stubEnv("ROVE_DESKTOP_BROWSER_SOCKET_PATH", join(dir, "absent.sock"))
    let caught: unknown
    try {
      await invokeVerb("web", ["tab", "list"], { client: null, runtime: stubRuntime() })
    } catch (err) {
      caught = err
    }
    expect(caught).toMatchObject({ code: "DESKTOP_UNAVAILABLE" })
    expect((caught as { data?: { hint?: string } }).data?.hint).toContain("`rove api web nav <url>`")
  })

  describe("without Rove Desktop", () => {
    function noDesktop() {
      const dir = mkdtempSync(join(tmpdir(), "rove-api-web-absent-"))
      dirs.push(dir)
      vi.stubEnv("ROVE_DESKTOP_BROWSER_SOCKET_PATH", join(dir, "absent.sock"))
      vi.stubEnv("ROVE_TASK_ID", "t1")
      const client = new FakeClient({
        "panel.show": () => ({ shown: 1, note: "open in the side panel", remembered: 1, viewers: [] }),
      })
      return { client, deps: { client, runtime: stubRuntime() } }
    }

    it("nav shows the page in Rove Web as panel-show does, and says so", async () => {
      const { client, deps } = noDesktop()
      const shown = await invokeVerb("web", ["nav", "http://localhost:8765/index.html"], deps)
      await invokeVerb("panel-show", ["--view", "browser", "--url", "http://localhost:8765/index.html"], deps)
      expect(client.requests[0]).toEqual(client.requests[1])
      expect(shown).toMatchObject({ shown: 1, remembered: 1, viewers: [] })
      expect((shown as { note: string }).note).toBe(
        "Rove Desktop is not running, so this went to Rove Web's Browser panel: open in the side panel. The other `web` commands work only in Rove Desktop.",
      )
    })

    it("nav for a person on a phone speaks of the phone only", async () => {
      const { deps } = noDesktop()
      const client = new FakeClient({
        "panel.show": () => ({ shown: 0, phones: 1, note: "one tap shows it", remembered: 1, viewers: [] }),
      })
      const { note } = (await invokeVerb("web", ["nav", "http://localhost:1/"], { ...deps, client })) as {
        note: string
      }
      expect(note).toContain("one tap shows it")
      expect(note).not.toMatch(/Rove Web|panel/i)
    })

    it("nav names the flags that do nothing there, and takes the session it is given", async () => {
      const { client, deps } = noDesktop()
      const argv = [
        "nav",
        "http://localhost:1/",
        "--task-id",
        "t9",
        "--force",
        "--wait-until",
        "load",
        "--timeout",
        "900",
      ]
      const { note } = (await invokeVerb("web", argv, deps)) as { note: string }
      expect(note).toMatch(/Not used there: --wait-until, --timeout, --force\.$/)
      expect(client.requests[0]?.payload).toMatchObject({ taskId: "t9" })
    })

    it.each([
      [["nav", "http://localhost:1/", "--background"]],
      [["nav", "http://localhost:1/", "--id", "b-1"]],
      [["nav", "back"]],
      [["tab", "new", "http://localhost:1/"]],
      [["snap"]],
    ])("%j still needs it", async (argv) => {
      const { client, deps } = noDesktop()
      await expectApiError(() => invokeVerb("web", argv, deps), "DESKTOP_UNAVAILABLE")
      expect(client.requests).toEqual([])
    })
  })

  it("a page Rove Desktop could not open is its own error, not shown elsewhere", async () => {
    const { socketPath } = await startFakeDesktopIpc(() => {
      throw new Error("no such tab")
    })
    vi.stubEnv("ROVE_DESKTOP_BROWSER_SOCKET_PATH", socketPath)
    const client = new FakeClient({})
    await expectApiError(
      () => invokeVerb("web", ["nav", "http://localhost:1/"], { client, runtime: stubRuntime() }),
      "TAB_NOT_FOUND",
    )
    expect(client.requests).toEqual([])
  })

  it("validates required flags and JSON payloads before opening the socket", async () => {
    const deps = { client: null, runtime: stubRuntime() }
    await expectApiError(() => invokeVerb("web", [], deps), "MISSING_FLAG")
    await expectApiError(() => invokeVerb("web", ["nav"], deps), "MISSING_FLAG")
    await expectApiError(() => invokeVerb("web", ["eval"], deps), "MISSING_FLAG")
    await expectApiError(() => invokeVerb("web", ["batch", "not-json"], deps), "BAD_FLAG")
    await expectApiError(() => invokeVerb("web", ["fetch", "https://x.test", "--headers", "[]"], deps), "BAD_FLAG")
  })

  it("defaultDesktopBrowserSocketPath matches the rove-desktop socket convention", () => {
    expect(defaultDesktopBrowserSocketPath("/tmp/r", "darwin")).toBe("/tmp/r/.rove/desktop-browser.sock")
    expect(defaultDesktopBrowserSocketPath("C:\\Users\\alice", "win32")).toMatch(
      /^\\\\\.\\pipe\\rove-[0-9a-f]{8}-desktop-browser$/,
    )
  })
})

describe("uploading a file with web batch", () => {
  const upload = (...files: string[]) => JSON.stringify([{ action: "upload", ref: "@e1", files }])
  const batch = (steps: string, caller?: { cli: boolean; insideWorktree?: string }) =>
    invokeVerb("web", ["batch", steps], { client: null, runtime: stubRuntime(), ...(caller ? { caller } : {}) })

  it("sends absolute paths, and refuses callers that may not read this computer's files", async () => {
    const { socketPath, requests } = await startFakeDesktopIpc(() => ({
      ok: true,
      results: [{ index: 0, action: "upload", ok: true, value: { files: 1 } }],
    }))
    vi.stubEnv("ROVE_DESKTOP_BROWSER_SOCKET_PATH", socketPath)
    await batch(upload("package.zip"))
    expect(requests[0]?.params.steps).toEqual([{ action: "upload", ref: "@e1", files: [resolve("package.zip")] }])

    await expectApiError(
      () => batch(upload("/etc/hosts"), { cli: false, insideWorktree: "mcp:standard" }),
      "MCP_FORBIDDEN",
    )
    await expectApiError(() => batch(upload("package.zip"), { cli: false }), "BAD_FLAG")
    await expectApiError(() => batch(upload()), "BAD_FLAG")
    expect(requests).toHaveLength(1)
  })

  it("does not report success when an older Rove Desktop skipped the upload", async () => {
    const { socketPath } = await startFakeDesktopIpc(() => ({
      ok: true,
      results: [{ index: 0, action: "upload", ok: true }],
    }))
    vi.stubEnv("ROVE_DESKTOP_BROWSER_SOCKET_PATH", socketPath)
    await expectApiError(() => batch(upload("package.zip")), "BROWSER_ERROR")
  })
})
