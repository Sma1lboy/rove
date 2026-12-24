import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  paste: vi.fn(async () => true),
  request: vi.fn(),
}))

vi.mock("@sma1lboy/rove-core/engine/session/hosted-session.ts", () => ({ pastePromptWhenEngineUp: mocks.paste }))
vi.mock("../../src/tui/panes/terminal/pty-hosted-client.ts", () => ({
  getSharedPtyClient: async () => ({ request: mocks.request, onLifecycle: () => () => {} }),
  routeAdd: () => {},
  routeRemove: () => {},
  routeCount: () => 1,
  warmHostedShell: () => {},
}))

import { HostedTaskPty } from "../../src/tui/panes/terminal/pty-hosted.ts"

let tmpHome: string
let originalHome: string | undefined

beforeEach(() => {
  tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "rove-pty-hosted-fm-"))
  originalHome = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = tmpHome
  mocks.paste.mockClear()
})

afterEach(() => {
  if (originalHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = originalHome
  fs.rmSync(tmpHome, { recursive: true, force: true })
})

function openWith(result: unknown): void {
  mocks.request.mockImplementation((name: string) => {
    if (name === "pty.open") return Promise.resolve(result)
    return Promise.resolve({})
  })
}

describe("HostedTaskPty first-message paste", () => {
  it("hands firstMessage to pastePromptWhenEngineUp on a fresh spawn", async () => {
    openWith({ alive: true, created: true, replay: "", pid: 42, offset: 0 })
    const pty = new HostedTaskPty({
      taskId: "task-1::tab-1",
      cwd: "/repo/wt",
      command: ["kimi"],
      firstMessage: "fix it",
      engineBin: "kimi",
      engineVendor: "kimi",
      cols: 60,
      rows: 12,
    })
    await vi.waitFor(() => expect(mocks.paste).toHaveBeenCalledOnce())
    expect(mocks.paste).toHaveBeenCalledWith(expect.anything(), "task-1::tab-1", "kimi", "fix it", {
      vendor: "kimi",
      menuTimeoutMs: Number.POSITIVE_INFINITY,
    })
    pty.detach()
  })

  it("does NOT redeliver on a reattach to an existing session", async () => {
    openWith({ alive: true, created: false, replay: "", pid: 42, offset: 0 })
    const pty = new HostedTaskPty({
      taskId: "task-1::tab-1",
      cwd: "/repo/wt",
      command: ["kimi"],
      firstMessage: "fix it",
      engineBin: "kimi",
      cols: 60,
      rows: 12,
    })
    await vi.waitFor(() => expect((pty as unknown as { opened: boolean }).opened).toBe(true))
    expect(mocks.paste).not.toHaveBeenCalled()
    pty.detach()
  })

  it("does nothing when the spawn carries no firstMessage (argv vendors)", async () => {
    openWith({ alive: true, created: true, replay: "", pid: 42, offset: 0 })
    const pty = new HostedTaskPty({ taskId: "task-1::tab-1", cwd: "/repo/wt", command: ["claude"], cols: 60, rows: 12 })
    await vi.waitFor(() => expect((pty as unknown as { opened: boolean }).opened).toBe(true))
    expect(mocks.paste).not.toHaveBeenCalled()
    pty.detach()
  })

  it("queues keystrokes typed before the open lands and flushes them after", async () => {
    openWith({ alive: true, created: true, replay: "", pid: 42, offset: 0 })
    const pty = new HostedTaskPty({ taskId: "task-1::tab-1", cwd: "/repo/wt", command: ["kimi"], cols: 60, rows: 12 })
    pty.write("typed-early")
    await vi.waitFor(() =>
      expect(mocks.request).toHaveBeenCalledWith("pty.write", { key: "task-1::tab-1", data: "typed-early" }),
    )
    pty.detach()
  })

  it("kill() ends the REMOTE child through the host", async () => {
    openWith({ alive: true, created: true, replay: "", pid: 42, offset: 0 })
    const pty = new HostedTaskPty({ taskId: "task-1::tab-1", cwd: "/repo/wt", command: ["kimi"], cols: 60, rows: 12 })
    await vi.waitFor(() => expect(mocks.request).toHaveBeenCalledWith("pty.open", expect.anything()))
    pty.kill()
    expect(mocks.request).toHaveBeenCalledWith("pty.kill", { key: "task-1::tab-1" })
    expect(pty.killed).toBe(true)
  })

  it("a pid-matching exit frame for OUR child marks the handle dead", async () => {
    openWith({ alive: true, created: true, replay: "", pid: 42, offset: 0 })
    const pty = new HostedTaskPty({ taskId: "task-1::tab-1", cwd: "/repo/wt", command: ["kimi"], cols: 60, rows: 12 })
    await vi.waitFor(() => expect(pty.shellPid).toBe(42))
    pty.remoteExited(43)
    expect(pty.killed).toBe(false)
    pty.remoteExited(42)
    expect(pty.killed).toBe(true)
  })
})

it("output that lands with the open reply is drawn once, after the replay, and counted", async () => {
  const b64 = (text: string): string => Buffer.from(text).toString("base64")
  mocks.request.mockImplementation((name: string) => {
    if (name !== "pty.open") return Promise.resolve({})
    pty.feedFrame(b64("old\r\n"), 5)
    pty.feedFrame(b64("new\r\n"), 10)
    return Promise.resolve({ alive: true, created: false, replay: b64("old\r\n"), pid: 42, offset: 5 })
  })
  const pty = new HostedTaskPty({ taskId: "task-1::tab-1", cwd: "/repo/wt", command: ["bash"], cols: 60, rows: 12 })
  await vi.waitFor(() => expect(pty.capturePark()?.byteOffset).toBe(10))
  const drawn = () =>
    pty
      .capture()
      .map((row) =>
        row
          .map((c) => c.text)
          .join("")
          .trim(),
      )
      .filter((row) => row !== "")
  await vi.waitFor(() => expect(drawn()).toEqual(["old", "new"]))
  pty.detach()
})

it("publishes host-confirmed relaunch without repeating the first prompt", async () => {
  openWith({ alive: true, created: false, respawned: true, replay: "", pid: 99, offset: 0 })
  const pty = new HostedTaskPty({ taskId: "recovery", cwd: tmpHome, command: ["bash"], firstMessage: "never repeat" })
  const seen: unknown[] = []
  const unsubscribe = pty.onRecovery((state) => seen.push(state))
  await vi.waitFor(() => expect(seen).toContain("relaunched"))
  expect(pty.shellPid).toBe(99)
  expect(mocks.paste).not.toHaveBeenCalled()
  unsubscribe()
  pty.detach()
})
