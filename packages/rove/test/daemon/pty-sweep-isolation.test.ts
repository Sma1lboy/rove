import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import net from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { sweepPtyHostSessions } from "@sma1lboy/rove-daemon/client/pty-process.ts"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

describe("sweepPtyHostSessions homeDir isolation", () => {
  let dir: string
  let server: net.Server | null = null

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "rove-sweep-"))
    mkdirSync(join(dir, ".rove"), { recursive: true })
  })

  afterEach(async () => {
    if (server) await new Promise((resolve) => server?.close(resolve))
    server = null
    rmSync(dir, { recursive: true, force: true })
  })

  it("connects to the pty socket under the given homeDir, not the ambient default", async () => {
    const socketPath = join(dir, ".rove", "pty.sock")
    let connections = 0
    server = net.createServer((socket) => {
      connections++
      socket.destroy()
    })
    await new Promise<void>((resolve) => server?.listen(socketPath, resolve))

    await sweepPtyHostSessions(() => [], dir)

    expect(connections).toBe(1)
  })
})
