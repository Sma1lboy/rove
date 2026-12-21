import { afterEach, describe, expect, test } from "bun:test"
import { type HostedSessionRpc, deliverToHostedKey } from "@sma1lboy/rove-core/engine/session/hosted-session.ts"
import type { DaemonFrame } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { PtyHost } from "@sma1lboy/rove-daemon/daemon/pty/pty-host.ts"

const hosts: PtyHost[] = []

function makeHost(): PtyHost {
  const host = new PtyHost({})
  hosts.push(host)
  return host
}

afterEach(async () => {
  await Promise.all(hosts.splice(0).map((host) => host.killAll()))
})

function collector(): { frames: DaemonFrame[]; sink: (frame: DaemonFrame) => void } {
  const frames: DaemonFrame[] = []
  return { frames, sink: (frame) => frames.push(frame) }
}

function dataText(frames: DaemonFrame[]): string {
  let out = ""
  for (const frame of frames) {
    if (frame.type === "event" && frame.name === "pty.data") {
      out += Buffer.from((frame.payload as { data: string }).data, "base64").toString("utf8")
    }
  }
  return out
}

async function until(cond: () => boolean, ms = 5000): Promise<void> {
  const start = Date.now()
  while (!cond()) {
    if (Date.now() - start > ms) throw new Error("timeout waiting for condition")
    await new Promise((r) => setTimeout(r, 20))
  }
}

function deliveryRpc(host: PtyHost): HostedSessionRpc {
  return {
    request: async <T>(name: string, payload?: unknown): Promise<T> => {
      const p = payload as { key: string; data?: string }
      if (name === "pty.peek") return host.peek(p.key) as T
      if (name === "pty.write") {
        host.write(p.key, p.data ?? "")
        return {} as T
      }
      throw new Error(`delivery used forbidden rpc: ${name}`)
    },
  }
}

describe("prompt delivery vs pane size", () => {
  test("after a peer delivery, the PTY still has the attached pane's size", async () => {
    const host = makeHost()
    const { frames, sink } = collector()
    const open = host.open("t1::tab-1", { cwd: process.cwd(), command: ["/bin/sh"], cols: 120, rows: 10 }, {}, sink)
    expect(open.alive).toBe(true)

    const delivered = await deliverToHostedKey(deliveryRpc(host), "t1::tab-1", "true", {
      pasteReadyTimeoutMs: 200,
    })
    expect(delivered).not.toBeNull()
    expect(delivered?.ready).toBe(false)
    await until(() => dataText(frames).includes("true"))

    host.write("t1::tab-1", "stty size\n")
    await until(() => dataText(frames).includes("10 120"))
    expect(dataText(frames)).not.toInclude("24 80")
  })

  test("delivery into a dead session is refused without writing", async () => {
    const host = makeHost()
    const { sink } = collector()
    host.open("t1::tab-1", { cwd: process.cwd(), command: ["/bin/sh"], cols: 120, rows: 10 }, {}, sink)
    host.write("t1::tab-1", "exit\n")
    await until(() => host.peek("t1::tab-1").alive === false)
    expect(await deliverToHostedKey(deliveryRpc(host), "t1::tab-1", "true", { pasteReadyTimeoutMs: 200 })).toBeNull()
  })

  test("a SIZED reattach still resizes (tmux last-attach-wins is preserved)", async () => {
    const host = makeHost()
    const a = collector()
    host.open("t1::tab-1", { cwd: process.cwd(), command: ["/bin/sh"], cols: 120, rows: 10 }, {}, a.sink)
    const b = collector()
    host.open("t1::tab-1", { cwd: process.cwd(), cols: 90, rows: 20 }, { other: true }, b.sink)
    host.write("t1::tab-1", "stty size\n")
    await until(() => dataText(b.frames).includes("20 90"))
  })
})
