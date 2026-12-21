import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { PTY_WRITE_FAILED } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import type { PtyChild, PtyDriver, PtyExit } from "@sma1lboy/rove-daemon/daemon/pty/pty-driver.ts"
import { type PtyHostServer, startPtyHostServer } from "@sma1lboy/rove-daemon/daemon/pty/pty-server.ts"
import { afterEach, beforeEach, expect, it } from "vitest"

let dir: string
let savedHome: string | undefined
let server: PtyHostServer
let client: RoveDaemonClient

class BrokenPipeChild implements PtyChild {
  readonly pid = 1
  private settle!: (exit: PtyExit) => void
  readonly exited = new Promise<PtyExit>((resolve) => {
    this.settle = resolve
  })
  write(): void {
    throw new Error("EIO")
  }
  resize(): void {}
  close(): void {}
  kill(signal: NodeJS.Signals): void {
    this.settle({ code: null, signal })
  }
}

const brokenPipeDriver: PtyDriver = () => new BrokenPipeChild()

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "rove-pty-write-"))
  savedHome = process.env.ROVE_HOME_DIR
  process.env.ROVE_HOME_DIR = dir
  server = await startPtyHostServer({
    socketPath: join(dir, "pty.sock"),
    pidPath: join(dir, "pty.pid"),
    freezeDir: join(dir, "pty-sessions"),
    driver: brokenPipeDriver,
    maxLifetimeMs: null,
  })
  client = new RoveDaemonClient(join(dir, "pty.sock"))
  await client.connect()
})

afterEach(async () => {
  client.close()
  await server.close().catch(() => {})
  if (savedHome === undefined) Reflect.deleteProperty(process.env, "ROVE_HOME_DIR")
  else process.env.ROVE_HOME_DIR = savedHome
  rmSync(dir, { recursive: true, force: true })
})

it("rejects pty.write when the session's terminal refuses the bytes, and keeps the session", async () => {
  await client.request("pty.open", { key: "t1::tab-1", cwd: dir, command: ["/bin/zsh"] })

  await expect(client.request("pty.write", { key: "t1::tab-1", data: "hello" })).rejects.toMatchObject({
    name: PTY_WRITE_FAILED,
  })

  const listed = await client.request<{ sessions: Array<{ alive: boolean }> }>("pty.list", {})
  expect(listed.sessions.filter((s) => s.alive)).toHaveLength(1)
})
