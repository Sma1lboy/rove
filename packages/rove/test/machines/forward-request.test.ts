import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { type Server, createServer } from "node:net"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { machineRequest } from "@sma1lboy/rove-core/machines/forward.ts"
import { RPC_HOME } from "@sma1lboy/rove-core/machines/rpc-home.ts"
import { localDaemonSocketPath } from "@sma1lboy/rove-core/machines/ssh-args.ts"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const far = { alias: "far", host: "far", auth: { kind: "key" as const } }
let home: string
let server: Server | null = null
const asked: string[] = []

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "rv-fwd-"))
  vi.stubEnv("ROVE_HOME_DIR", home)
  asked.length = 0
})
afterEach(() => {
  server?.close()
  server = null
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true, force: true })
})

async function machineThat(answers: (name: string) => string | "drop"): Promise<void> {
  const path = localDaemonSocketPath("far")
  mkdirSync(dirname(path), { recursive: true })
  const up = createServer((conn) => {
    conn.on("error", () => {})
    conn.on("data", (chunk) => {
      for (const line of String(chunk).split("\n").filter(Boolean)) {
        const { id, name } = JSON.parse(line)
        if (name === "hello") {
          conn.write(`${JSON.stringify({ type: "response", id, payload: {} })}\n`)
          continue
        }
        asked.push(name)
        const answer = answers(name)
        if (answer === "drop") return void conn.destroy()
        conn.write(`${JSON.stringify({ type: "response", id, error: { message: answer } })}\n`)
      }
    })
  })
  server = up
  await new Promise<void>((resolve) => up.listen(path, () => resolve()))
}

it("sends a write once, and says it may have happened when the link drops before the answer", async () => {
  await machineThat(() => "drop")
  await expect(machineRequest(far, "pr.merge", { taskId: "t" })).rejects.toMatchObject({
    code: "MACHINE_NO_ANSWER",
    data: { machine: "far" },
  })
  expect(asked).toEqual(["pr.merge"])
})

it("says the machine is unreachable, not unknown, when nothing was sent", async () => {
  await expect(machineRequest(far, "pr.merge", { taskId: "t" })).rejects.toMatchObject({ code: "MACHINE_UNREACHABLE" })
})

it("calls a request the other Rove has never heard of too old, not empty", async () => {
  await machineThat((name) => `unknown daemon request: ${name}`)
  await expect(machineRequest(far, "pr.check", { taskId: "t" })).rejects.toMatchObject({ code: "MACHINE_VERSION_SKEW" })
})

it("keeps the machine's own refusal", async () => {
  await machineThat(() => "task has no branch")
  await expect(machineRequest(far, "task.syncBase", { taskId: "t" })).rejects.toThrow("task has no branch")
})

it("runs the requests that write to a session where the session lives", () => {
  expect(RPC_HOME["task.setVendor"]).toBe("session")
  for (const name of ["pr.merge", "task.syncBase", "task.landPreflight"] as const) expect(RPC_HOME[name]).toBe("code")
})
