import { afterEach, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { TERMINAL_OPS } from "../src/ops/session/terminal.ts"
import { ownHome } from "./own-home.ts"
import { AUTH, connect, start, stopServers } from "./server-harness.ts"

ownHome()
afterEach(stopServers)

test("the attached web composer hands an OMP long prompt over as a file reference", async () => {
  const own = Bun.spawn(["sleep", "30"])
  try {
    const task = { id: "T1", vendor: "omp", command: "sleep 30" } as SerializedTask
    const h = start({
      areaOps: TERMINAL_OPS,
      api: {
        async verb<T>(): Promise<T> {
          throw new Error("unexpected verb")
        },
        async rpc<T>(): Promise<T> {
          return {} as T
        },
        localTask: () => task,
      },
    })
    h.pty.peeked = "\x1b[?2004h\r\n· ready · omp ·\r\n"
    h.pty.sessions = [{ key: "T1::tab-1", alive: true, pid: process.pid }]
    const client = await connect(h.url, AUTH)
    expect((await client.call("term.attach", { taskId: "T1", tabId: "tab-1" })).ok).toBe(true)
    const prompt = Array.from({ length: 100 }, (_, i) => `line ${i + 1} of the web composer long prompt`).join("\n")

    const reply = await client.call("tab.send", { taskId: "T1", tabId: "tab-1", prompt, terminalEngine: "omp" })

    expect(reply.result).toMatchObject({ delivered: true })
    const writes: string[] = []
    for (const [op, payload] of h.pty.calls) {
      if (op !== "pty.write" || !payload || typeof payload !== "object" || !("data" in payload)) continue
      if (typeof payload.data === "string") writes.push(payload.data)
    }
    expect(writes).toHaveLength(2)
    expect(writes[1]).toBe("\r")
    const reference = writes[0]!.slice(6, -6)
    expect(reference).toContain("The message is too long to paste into the input box.")
    const path = reference.split("\n")[1]!
    expect(readFileSync(path, "utf8")).toBe(prompt)
  } finally {
    own.kill()
  }
})
