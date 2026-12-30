import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { CURRENT_VERSION } from "@sma1lboy/rove-core/version.ts"
import { daemonCorePath } from "@sma1lboy/rove-daemon/daemon/runtime/daemon-core.ts"
import { afterEach, expect, it } from "vitest"
import { daemonRuntime } from "../../src/core/daemon-runtime.ts"
import { type DaemonHarness, bootDaemonHarness } from "./harness.ts"

let h: DaemonHarness

afterEach(() => h.close())

it("says which Rove it runs from, in daemon.status, hello and daemon.core", async () => {
  h = await bootDaemonHarness()
  const client = h.client()
  const status = await client.request<{ invocation: string[]; dev: boolean }>("daemon.status")
  expect(status.dev).toBe(true)
  expect(existsSync(status.invocation[0] as string)).toBe(true)
  expect(existsSync(status.invocation.at(-1) as string)).toBe(true)
  expect(await client.request("hello", { tasks: false })).toMatchObject({
    invocation: status.invocation,
    dev: true,
  })
  expect(JSON.parse(readFileSync(daemonCorePath(h.dir), "utf8"))).toEqual({
    version: CURRENT_VERSION,
    invocation: status.invocation,
  })
})

it("answers hello from a client that names no version", async () => {
  h = await bootDaemonHarness()
  const raw = await h.rawSocket()
  raw.request("hello", { tasks: false })
  const reply = await raw.nextFrame((frame) => frame.id === "1")
  expect(reply.error).toBeUndefined()
  expect(reply.payload).toMatchObject({ roveVersion: CURRENT_VERSION })
})

function installedCore(version: string) {
  const root = mkdtempSync(join(tmpdir(), "rove-core-"))
  mkdirSync(join(root, "dist/cli"), { recursive: true })
  const entry = join(root, "dist/cli/rove-run.js")
  writeFileSync(entry, "")
  const putVersion = (next: string) => writeFileSync(join(root, "package.json"), JSON.stringify({ version: next }))
  putVersion(version)
  return { invocation: [process.execPath, entry], putVersion }
}

async function stopReply(payload: Record<string, unknown>) {
  const raw = await h.rawSocket()
  raw.request("daemon.stop", payload)
  return (await raw.nextFrame((frame) => frame.id === "1")).error
}

it.each([{ roveVersion: "0.9.399" }, { roveVersion: "0.9.400-next.7" }, {}])(
  "refuses a restart from %j, in the words published CLIs obey",
  async (caller) => {
    const { invocation } = installedCore("0.9.400")
    h = await bootDaemonHarness({ server: { runtime: { ...daemonRuntime, currentVersion: "0.9.400", invocation } } })
    expect(await stopReply({ reason: "restart", ...caller })).toMatchObject({
      name: "PtyStopRefused",
      message: expect.stringContaining("rove daemon stop"),
    })
    expect(await h.client().request("daemon.status")).toMatchObject({ roveVersion: "0.9.400" })
  },
)

it.each([
  ["stop from an older Rove", { reason: "stop", roveVersion: "0.0.1" }, "0.9.400"],
  ["restart --force", { reason: "restart", roveVersion: "0.0.1", force: true }, "0.9.400"],
  ["restart from the same version", { reason: "restart", roveVersion: "0.9.400" }, "0.9.400"],
  ["restart after npm put an older version in its folder", { reason: "restart" }, "0.9.350"],
])("obeys a %s", async (_name, payload, onDisk) => {
  const core = installedCore("0.9.400")
  core.putVersion(onDisk)
  const runtime = { ...daemonRuntime, currentVersion: "0.9.400", invocation: core.invocation }
  h = await bootDaemonHarness({ server: { runtime } })
  expect(await stopReply(payload)).toBeUndefined()
  await h.server.closed
})
