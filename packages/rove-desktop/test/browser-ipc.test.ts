import { afterEach, describe, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { createConnection } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { type BrowserIpcHandler, type BrowserIpcServer, startBrowserIpcServer } from "../src/browser/browser-ipc"
import {
  type IpcResponse,
  desktopBrowserSocketPath,
  isSafeExternalUrl,
  scaleBounds,
  validateBrowserUrl,
} from "../src/browser/browser-protocol"

function sendLine(socketPath: string, payload: unknown): Promise<IpcResponse> {
  return new Promise((resolve, reject) => {
    const sock = createConnection(socketPath)
    let buf = ""
    sock.setEncoding("utf8")
    sock.once("error", reject)
    sock.once("connect", () => sock.write(`${JSON.stringify(payload)}\n`))
    sock.on("data", (chunk: string) => {
      buf += chunk
      const nl = buf.indexOf("\n")
      if (nl === -1) return
      sock.destroy()
      resolve(JSON.parse(buf.slice(0, nl)) as IpcResponse)
    })
  })
}

const dirs: string[] = []
const servers: BrowserIpcServer[] = []

afterEach(async () => {
  while (servers.length) await servers.pop()!.close()
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true })
})

describe("browser-ipc", () => {
  test("routes tab, nav, snap, eval, batch, fetch, and handoff over a local socket", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-desktop-ipc-"))
    dirs.push(dir)
    const socketPath = join(dir, "browser.sock")
    const calls: Array<{ method: string; arg: unknown }> = []

    const handler: BrowserIpcHandler = {
      listTabs: (taskId) => {
        calls.push({ method: "tab.list", arg: taskId })
        return { tabs: [{ id: "b-1", url: "https://example.com", owner: "human" }], activeTabId: "b-1" }
      },
      newTab: (opts) => {
        calls.push({ method: "tab.new", arg: opts })
        return { id: "b-2", url: opts.url ?? "", owner: opts.owner ?? "agent" }
      },
      closeTab: (id, taskId) => {
        calls.push({ method: "tab.close", arg: { id, taskId } })
        if (id === "missing") throw new Error("TAB_NOT_FOUND: no such tab")
        return { closed: true, id: id ?? "b-1" }
      },
      focusTab: (id, taskId) => {
        calls.push({ method: "tab.focus", arg: { id, taskId } })
        return { id: id ?? "b-1", visible: true }
      },
      handoffTab: (opts) => ({ id: opts.id ?? "b-1", owner: opts.owner ?? "human", previousOwner: "agent" }),
      navigate: (opts) => {
        calls.push({ method: "nav", arg: opts })
        return { id: opts.id ?? "b-1", url: opts.url ?? "https://example.com", go: opts.go }
      },
      snap: (opts) => ({
        id: opts.id ?? "b-1",
        interactive: opts.interactive,
        root: opts.root,
        text: '@e1 [button] "Go"',
        nodes: [],
      }),
      eval: (opts) => {
        calls.push({ method: "eval", arg: opts })
        return { id: opts.id ?? "b-1", value: opts.expr }
      },
      batch: (opts) => {
        calls.push({ method: "batch", arg: opts })
        return {
          id: opts.id ?? "b-1",
          ok: true,
          completed: opts.steps.length,
          total: opts.steps.length,
          results: [],
        }
      },
      fetch: (opts) => ({ id: opts.id ?? "b-1", url: opts.url, status: 200, ok: true, body: "{}" }),
      screenshot: (opts) => {
        calls.push({ method: "screenshot", arg: opts })
        return {
          id: opts.id ?? "b-1",
          url: "https://example.com",
          title: "Example",
          path: opts.out ?? "/tmp/shot.png",
          width: 800,
          height: 600,
        }
      },
    }

    servers.push(await startBrowserIpcServer(handler, { socketPath }))

    const listed = await sendLine(socketPath, { id: "1", method: "tab.list", params: { taskId: "t-1" } })
    expect(listed).toEqual({
      id: "1",
      ok: true,
      result: { tabs: [{ id: "b-1", url: "https://example.com", owner: "human" }], activeTabId: "b-1" },
    })

    const snapped = await sendLine(socketPath, {
      id: "2",
      method: "snap",
      params: { id: "b-1", interactive: true, root: "@e2" },
    })
    expect(snapped.ok).toBe(true)
    if (snapped.ok) expect(snapped.result).toMatchObject({ interactive: true, root: "@e2" })

    const handed = await sendLine(socketPath, {
      id: "3",
      method: "tab.handoff",
      params: { id: "b-1", owner: "human", reason: "2FA login" },
    })
    expect(handed).toEqual({
      id: "3",
      ok: true,
      result: { id: "b-1", owner: "human", previousOwner: "agent" },
    })

    const missing = await sendLine(socketPath, { id: "4", method: "tab.close", params: { id: "missing" } })
    expect(missing).toEqual({
      id: "4",
      ok: false,
      error: { code: "TAB_NOT_FOUND", message: "no such tab" },
    })

    const unknown = await sendLine(socketPath, { id: "5", method: "bogus" })
    expect(unknown).toEqual({
      id: "5",
      ok: false,
      error: { code: "UNKNOWN_METHOD", message: 'unsupported browser IPC method "bogus"' },
    })

    const shot = await sendLine(socketPath, {
      id: "6",
      method: "screenshot",
      params: { taskId: "t-1", out: "/tmp/out.png" },
    })
    expect(shot).toEqual({
      id: "6",
      ok: true,
      result: {
        id: "b-1",
        url: "https://example.com",
        title: "Example",
        path: "/tmp/out.png",
        width: 800,
        height: 600,
      },
    })

    const focusDefault = await sendLine(socketPath, { id: "7", method: "tab.focus", params: { taskId: "t-1" } })
    expect(focusDefault).toEqual({ id: "7", ok: true, result: { id: "b-1", visible: true } })

    const closeDefault = await sendLine(socketPath, { id: "8", method: "tab.close", params: { taskId: "t-1" } })
    expect(closeDefault).toEqual({ id: "8", ok: true, result: { closed: true, id: "b-1" } })

    const navOpts = await sendLine(socketPath, {
      id: "9",
      method: "nav",
      params: { taskId: "t-1", url: "https://example.com", background: true, force: true },
    })
    expect(navOpts.ok).toBe(true)
    expect(calls.find((c) => c.method === "nav")?.arg).toMatchObject({ background: true, force: true })
  })

  test("handles abrupt client disconnect during async work and closes immediately with idle clients", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rove-desktop-ipc-"))
    dirs.push(dir)
    const socketPath = join(dir, "browser.sock")
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const handler: BrowserIpcHandler = {
      listTabs: () => ({ tabs: [], activeTabId: null }),
      newTab: () => ({ id: "b-1", url: "", owner: "agent" }),
      closeTab: (id) => ({ closed: true, id }),
      focusTab: (id) => ({ id }),
      handoffTab: () => ({ id: "b-1" }),
      navigate: () => ({ id: "b-1" }),
      snap: async () => {
        await gate
        return { id: "b-1", text: "", nodes: [] }
      },
      eval: () => ({ id: "b-1", value: null }),
      batch: () => ({ id: "b-1", ok: true, completed: 0, total: 0, results: [] }),
      fetch: () => ({ id: "b-1", url: "", status: 200, ok: true, body: "" }),
      screenshot: () => ({ id: "b-1", url: "", title: "", path: "/tmp/s.png", width: 1, height: 1 }),
    }
    const server = await startBrowserIpcServer(handler, { socketPath })

    const abrupt = createConnection(socketPath)
    await new Promise<void>((resolve) => abrupt.once("connect", resolve))
    abrupt.write(`${JSON.stringify({ id: "1", method: "snap" })}\n`)
    abrupt.destroy()
    release()

    const idle = createConnection(socketPath)
    await new Promise<void>((resolve) => idle.once("connect", resolve))
    idle.on("error", () => {})

    await server.close()
    idle.destroy()
  })
})

describe("browser-protocol", () => {
  test("validateBrowserUrl allows http/https and blocks dangerous schemes and Rove's bridge origin", () => {
    expect(validateBrowserUrl("https://github.com/Sma1lboy/rove", "http://127.0.0.1:7890").href).toBe(
      "https://github.com/Sma1lboy/rove",
    )
    expect(validateBrowserUrl("http://localhost:3000/app", "http://127.0.0.1:7890").href).toBe(
      "http://localhost:3000/app",
    )
    expect(() => validateBrowserUrl("http://127.0.0.1:7890/#token=secret", "http://127.0.0.1:7890")).toThrow(
      /bridge origin/,
    )
    expect(() => validateBrowserUrl("javascript:alert(1)", null)).toThrow(/unsupported URL scheme/)
    expect(() => validateBrowserUrl("file:///etc/passwd", null)).toThrow(/unsupported URL scheme/)
  })

  test("desktopBrowserSocketPath fits long paths and uses named pipes on Windows", () => {
    const short = desktopBrowserSocketPath("/tmp/r", "darwin")
    expect(short).toBe("/tmp/r/.rove/desktop-browser.sock")
    const deep = desktopBrowserSocketPath(`/tmp/${"a".repeat(120)}`, "darwin")
    expect(Buffer.byteLength(deep, "utf8")).toBeLessThanOrEqual(100)
    expect(deep).toContain("-desktop-browser.sock")
    expect(desktopBrowserSocketPath("C:\\Users\\alice", "win32")).toMatch(
      /^\\\\\.\\pipe\\rove-[0-9a-f]{8}-desktop-browser$/,
    )
  })

  test("scaleBounds maps zoomed CSS coordinates back to window DIPs and rejects non-positive scales", () => {
    expect(scaleBounds({ x: 800, y: 80, width: 400, height: 700 }, 1.2)).toEqual({
      x: 960,
      y: 96,
      width: 480,
      height: 840,
    })
    expect(scaleBounds({ x: -10, y: 12.4, width: 300, height: 400 }, 0)).toEqual({
      x: 0,
      y: 12,
      width: 300,
      height: 400,
    })
  })

  test("isSafeExternalUrl permits http, https, and mailto and rejects local or script schemes", () => {
    expect(isSafeExternalUrl("https://docs.rove.run")).toBe(true)
    expect(isSafeExternalUrl("http://localhost:3000")).toBe(true)
    expect(isSafeExternalUrl("mailto:team@rove.run")).toBe(true)
    expect(isSafeExternalUrl("file:///System/Applications/Calculator.app")).toBe(false)
    expect(isSafeExternalUrl("javascript:alert(1)")).toBe(false)
    expect(isSafeExternalUrl("not a url")).toBe(false)
  })
})
