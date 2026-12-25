import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { invokeVerb } from "@sma1lboy/rove-api/cli/api-cmd.ts"
import { defaultApiRuntime } from "@sma1lboy/rove-api/cli/api/runtime/runtime.ts"
import { writeHostedPromptIfLive } from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { defaultPtyHostPidPath, defaultPtyHostSocketPath } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import type { PtyChild, PtyExit } from "@sma1lboy/rove-daemon/daemon/pty/pty-driver.ts"
import { type PtyHostServer, startPtyHostServer } from "@sma1lboy/rove-daemon/daemon/pty/pty-server.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { FakeClient, stubRuntime, taskFixture } from "../cli/api-handler-fixtures.ts"
import { INPUT_SCREEN } from "../engine/input-screen.ts"

const presence = vi.hoisted(() => ({ kind: "engine" }))
vi.mock("@sma1lboy/rove-core/engine/session/session-engine-presence.ts", () => ({
  enginePresence: async () => ({ kind: presence.kind, vendor: "claude" }),
}))

const KEY = "t1::tab-1"

let home: string
let server: PtyHostServer
let pty: RoveDaemonClient
let typed: string[]
let onWrite: (data: string) => void
let exit: () => void

beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), "rove-sent-"))
  vi.stubEnv("ROVE_HOME_DIR", home)
  typed = []
  onWrite = () => {}
  presence.kind = "engine"
  server = await startPtyHostServer({
    socketPath: defaultPtyHostSocketPath(home),
    pidPath: defaultPtyHostPidPath(home),
    freezeDir: join(home, "freeze"),
    maxLifetimeMs: null,
    driver: (request): PtyChild => {
      let settle!: (status: PtyExit) => void
      const exited = new Promise<PtyExit>((resolve) => {
        settle = resolve
      })
      exit = () => settle({ code: 0, signal: null })
      request.onData(INPUT_SCREEN)
      return {
        pid: 1,
        exited,
        write(data) {
          onWrite(data)
          typed.push(data)
          request.onData(data)
        },
        resize() {},
        close() {},
        kill: () => exit(),
      }
    },
  })
  pty = new RoveDaemonClient(defaultPtyHostSocketPath(home))
  await pty.connect()
  await pty.request("pty.open", { key: KEY, cwd: home, command: ["claude"] })
})

afterEach(async () => {
  pty.close()
  await server.close()
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true, force: true })
})

const task = () => taskFixture({ id: "t1", vendor: "claude", worktreePath: home })

function daemon(onList = () => {}, more = {}) {
  return new FakeClient({
    "task.get": () => ({ task: task() }),
    "task.list": () => {
      onList()
      return { tasks: [task()] }
    },
    "debug.inspect": () => ({ activity: { tasks: {}, tabs: {} } }),
    "engine.reportEvent": () => ({}),
    ...more,
  })
}

const send = (client = daemon(), flags: string[] = []) =>
  invokeVerb("send", ["--task-id", "t1", "--tab", "tab-1", "--plain", "--prompt", "fix the login page", ...flags], {
    client,
    runtime: stubRuntime({ deliverPrompt: defaultApiRuntime.deliverPrompt }),
  })

it("sends to a session that is running", async () => {
  expect(await send()).toMatchObject({ delivered: true, promptEcho: "confirmed" })
  expect(typed.at(-1)).toBe("\r")
})

it("does not say a message was sent when the session ended before Enter", async () => {
  onWrite = (data) => {
    if (data.includes("fix the login page")) exit()
  }
  await expect(send()).rejects.toMatchObject({ code: "NOT_DELIVERED" })
})

it("says the text is still in the input box when only Enter failed", async () => {
  onWrite = (data) => {
    if (data === "\r") throw new Error("EIO")
  }
  await expect(send()).rejects.toMatchObject({ code: "TYPED_NOT_SENT" })
  expect(typed.join("")).toContain("fix the login page")
})

it("does not type an answer or a tracked message again on the next send when only Enter failed", async () => {
  onWrite = (data) => {
    if (data === "\r") throw new Error("EIO")
  }
  const client = daemon(undefined, {
    "delivery.arm": () => ({ deliveryId: "d1" }),
    "delivery.settle": () => ({}),
    "gate.takeUndelivered": () => ({ text: "answer: yes", gateIds: ["g1"] }),
    "gate.markDelivered": () => ({}),
  })
  await expect(send(client, ["--expect-report"])).rejects.toMatchObject({ code: "TYPED_NOT_SENT" })
  expect(typed.join("")).toContain("answer: yes")
  expect(client.requests).toContainEqual({ name: "gate.markDelivered", payload: { gateIds: ["g1"] } })
  expect(client.requests).toContainEqual({
    name: "delivery.settle",
    payload: { deliveryId: "d1", delivered: true, tabId: "tab-1" },
  })
})

const hostWithoutWritten = {
  request: async <T>(name: string, payload?: unknown): Promise<T> => {
    const reply = await pty.request<T>(name as "pty.write", payload)
    return name === "pty.write" ? ({} as T) : reply
  },
}

it("tells the same truth through a terminal host from before this version", async () => {
  expect(await writeHostedPromptIfLive(hostWithoutWritten, KEY, "still here")).toMatchObject({ confirmed: true })
  onWrite = () => exit()
  expect(await writeHostedPromptIfLive(hostWithoutWritten, KEY, "gone")).toBeNull()
})

it("answers a write to an ended session without an error, which older apps take as a lost connection", async () => {
  exit()
  await vi.waitFor(async () => expect(await pty.request("pty.peek", { key: KEY })).toMatchObject({ alive: false }))
  expect(await pty.request("pty.write", { key: KEY, data: "x" })).toEqual({ written: false })
})

it("does not say a turn was stopped when the session ended first", async () => {
  const client = daemon(() => exit())
  await expect(
    invokeVerb("interrupt", ["--task-id", "t1", "--tab", "tab-1"], { client, runtime: stubRuntime() }),
  ).rejects.toMatchObject({ code: "TAB_NOT_FOUND" })
  expect(client.requestNames).not.toContain("engine.reportEvent")
})

it("does not press the stop key into the shell an exited engine left behind, or say it stopped a turn", async () => {
  presence.kind = "none"
  const client = daemon()
  const stop = () => invokeVerb("interrupt", ["--task-id", "t1", "--tab", "tab-1"], { client, runtime: stubRuntime() })
  await expect(stop()).rejects.toMatchObject({ code: "ENGINE_NOT_RUNNING" })
  expect(typed).toEqual([])
  expect(client.requestNames).not.toContain("engine.reportEvent")

  presence.kind = "engine"
  expect(await stop()).toMatchObject({ interrupted: true })
  expect(typed).toEqual(["\x1b"])
})
