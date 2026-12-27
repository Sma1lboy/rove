import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { forwardVerb, requireMachine, routeTarget } from "@sma1lboy/rove-core/machines/forward.ts"
import { addMachine } from "@sma1lboy/rove-core/machines/registry.ts"
import { sandboxExecShim } from "@sma1lboy/rove-core/machines/ssh-args.ts"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { ROVE_API_VERSION } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const box = vi.hoisted(() => ({ stopped: "" }))
vi.mock("@sma1lboy/rove-core/machines/tunnel.ts", async () => {
  const { existsSync } = await import("node:fs")
  return { ensureForwards: async () => !existsSync(box.stopped) }
})

const shim = sandboxExecShim("daytona-1")
const ran = join(dirname(shim), "ran")
const STATUS = JSON.stringify({
  running: true,
  socketPath: "/d.sock",
  ptySocketPath: "/p.sock",
  homeDir: "/home/daytona",
  hostname: "box",
  roveVersion: "0.9.355",
  pid: 1,
})

beforeEach(() => {
  mkdirSync(dirname(shim), { recursive: true })
  box.stopped = join(dirname(shim), "stopped")
  writeFileSync(box.stopped, "")
  writeFileSync(ran, "")
  writeFileSync(
    shim,
    `#!/bin/sh
echo "$@" >> '${ran}'
if [ "$1" = --no-wake ]; then [ -e '${box.stopped}' ] && exit 255; else rm -f '${box.stopped}'; fi
case "$*" in *"daemon status"*) echo '${STATUS}';; esac
`,
    { mode: 0o755 },
  )
  addMachine("daytona-1", {
    host: "sb-1",
    auth: { kind: "key" },
    loginPath: "/usr/bin",
    sockets: { daemon: "/d.sock", pty: "/p.sock" },
    sandbox: { provider: "daytona", id: "sb-1" },
  })
  vi.spyOn(RoveDaemonClient.prototype, "connect").mockResolvedValue(undefined as never)
  vi.spyOn(RoveDaemonClient.prototype, "request").mockResolvedValue({
    apiVersion: ROVE_API_VERSION,
    ok: true,
    result: { delivered: true },
    tasks: [{ id: "there" }],
  } as never)
})
afterEach(() => void vi.restoreAllMocks())

test.each(["list", "get-task", "search", "tabs", "read-output", "pty-list"])(
  "reading (%s) leaves a stopped sandbox stopped",
  async (verb) => {
    const answer = await forwardVerb(requireMachine("daytona-1"), verb, { "task-id": "there" })
    expect(answer).toMatchObject({ ok: false, error: { hint: expect.stringContaining("rove machine exec daytona-1") } })
    expect(existsSync(box.stopped)).toBe(true)
  },
)

test("only a message by session id looks inside a stopped sandbox, and an unknown session stays an error", async () => {
  const find = (taskId: string, verb: string) => routeTarget({ taskId, verb, isLocalTask: async () => false })
  await expect(find("there", "get-task")).rejects.toMatchObject({ code: "MACHINE_UNREACHABLE" })
  expect(existsSync(box.stopped)).toBe(true)
  expect((await find("there", "send"))?.alias).toBe("daytona-1")
  expect(existsSync(box.stopped)).toBe(false)
  writeFileSync(box.stopped, "")
  await expect(find("nowhere", "send")).rejects.toMatchObject({ code: "MACHINE_UNREACHABLE" })
})

test("a message to a session inside a stopped sandbox starts it once and is delivered", async () => {
  const answer = await forwardVerb(requireMachine("daytona-1"), "send", { "task-id": "there", prompt: "go on" })
  expect(answer).toMatchObject({ ok: true, result: { delivered: true } })
  const wakes = readFileSync(ran, "utf8")
    .split("\n")
    .filter((line) => line && !line.startsWith("--no-wake"))
  expect(wakes).toEqual(["sb-1 true"])
})
