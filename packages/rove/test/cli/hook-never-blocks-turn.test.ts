import { type ChildProcess, spawn } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { type Server, createServer } from "node:net"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { afterEach, expect, it } from "vitest"

const CLI = resolve(__dirname, "../../src/cli/rove.ts")
const RPC_TIMEOUT_MS = 60_000

let home: string | undefined
let server: Server | undefined
let child: ChildProcess | undefined

afterEach(async () => {
  child?.kill("SIGKILL")
  await new Promise((done) => (server ? server.close(done) : done(undefined)))
  if (home) rmSync(home, { recursive: true, force: true })
})

it("an activity hook exits on its own when the daemon never answers and stdin never closes", async () => {
  home = mkdtempSync(join(tmpdir(), "rhk-"))
  const socketPath = join(home, "d.sock")
  const received: string[] = []
  server = createServer((socket) => {
    let buffer = ""
    socket.on("error", () => {})
    socket.on("data", (chunk) => {
      buffer += chunk
      for (let end = buffer.indexOf("\n"); end >= 0; end = buffer.indexOf("\n")) {
        const frame = JSON.parse(buffer.slice(0, end)) as { id: string; name: string }
        buffer = buffer.slice(end + 1)
        received.push(frame.name)
        if (frame.name === "hello") socket.write(`${JSON.stringify({ type: "response", id: frame.id, payload: {} })}\n`)
      }
    })
  })
  await new Promise<void>((done) => server?.listen(socketPath, done))

  child = spawn("bun", ["--conditions=browser", CLI, "hook", "turn-complete", "--engine", "claude"], {
    stdio: ["pipe", "ignore", "ignore"],
    env: {
      ...process.env,
      ROVE_HOME_DIR: home,
      ROVE_DAEMON_SOCKET_PATH: socketPath,
      ROVE_RPC_TIMEOUT_MS: String(RPC_TIMEOUT_MS),
      ROVE_TASK_ID: "task-1",
    },
  })
  const startedAt = Date.now()
  const code = await new Promise<number | null>((done) => child?.on("exit", done))

  expect(code).toBe(0)
  expect(received).toContain("engine.reportEvent")
  expect(Date.now() - startedAt).toBeLessThan(RPC_TIMEOUT_MS / 2)
}, 45_000)
