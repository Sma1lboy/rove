import { mkdtempSync, rmSync } from "node:fs"
import { type Server, createServer } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { RoveDaemonClient } from "@sma1lboy/rove-daemon/client/index.ts"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const TRICKY = "任务 — 中文标题 🚀"

function splitMidCodepoint(line: string): [Buffer, Buffer] {
  const full = Buffer.from(`${line}\n`, "utf8")
  let cut = -1
  for (let i = 1; i < full.length; i++) {
    if ((full[i] & 0b1100_0000) === 0b1000_0000) {
      cut = i
      break
    }
  }
  if (cut === -1) throw new Error("test string had no multibyte character")
  return [full.subarray(0, cut), full.subarray(cut)]
}

describe("UTF-8 frame decode survives chunk boundaries (daemon → client)", () => {
  let raw: Server | null
  let socketPath: string
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "rove-utf8-"))
    socketPath = join(dir, "raw.sock")
    raw = null
  })

  afterEach(async () => {
    await new Promise<void>((resolve) => (raw ? raw.close(() => resolve()) : resolve()))
    rmSync(dir, { recursive: true, force: true })
  })

  it("reassembles an event frame whose multibyte char is split across writes", async () => {
    const eventLine = JSON.stringify({
      type: "event",
      name: "task.snapshot",
      payload: { tasks: [{ id: "t1", title: TRICKY }] },
    })
    const [head, tail] = splitMidCodepoint(eventLine)

    raw = createServer((socket) => {
      socket.write(head)
      setTimeout(() => socket.write(tail), 15)
    })
    await new Promise<void>((resolve) => raw?.listen(socketPath, () => resolve()))

    const client = new RoveDaemonClient(socketPath)
    const received: string[] = []
    client.onChannel("task.snapshot", (payload) => {
      received.push(...(payload as { tasks: Array<{ title: string }> }).tasks.map((t) => t.title))
    })
    await client.connect()

    await vi.waitFor(() => expect(received).toEqual([TRICKY]))
    client.close()
  })
})
