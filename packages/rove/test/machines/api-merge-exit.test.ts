import { execFile } from "node:child_process"
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { WebSocketServer } from "ws"

const resolveCore = (path: string) => createRequire(import.meta.url).resolve(`@sma1lboy/rove-core/machines/${path}`)
function killRecorded(pidFile: string): void {
  for (const pid of readFileSync(pidFile, "utf8").split("\n").filter(Boolean)) {
    try {
      process.kill(Number(pid), "SIGKILL")
    } catch {}
  }
}

const SSH_HUNG = `{ host: "hung", auth: { kind: "agent" }, sockets: { daemon: "/r/d.sock", pty: "/r/p.sock" } }`

const RELAY_ID = "0123456789abcdef"
const relayHung = (server: string) =>
  `{ host: "", auth: { kind: "key" }, relay: { id: "${RELAY_ID}", server: "${server}", hostName: "hung" } }`

async function runAgainstHungMachine(
  body: string,
  transport: "ssh" | "stdio" | "relay" = "ssh",
): Promise<{ out: unknown; stderr: string; ms: number }> {
  const dir = mkdtempSync(join(tmpdir(), "rove-hung-ssh-"))
  const bin = join(dir, "bin")
  mkdirSync(bin)
  const pids = join(dir, "ssh-pids")
  writeFileSync(pids, "")
  writeFileSync(join(bin, "ssh"), `#!/bin/sh\necho $$ >> "${pids}"\nexec sleep 600\n`)
  chmodSync(join(bin, "ssh"), 0o755)
  const relay = transport === "relay" ? new WebSocketServer({ port: 0, host: "127.0.0.1" }) : null
  if (relay) await new Promise((resolve) => relay.once("listening", resolve))
  const server = `http://127.0.0.1:${(relay?.address() as { port: number } | undefined)?.port}`
  const script = join(dir, "run.ts")
  writeFileSync(
    script,
    `import { mergeTaskList } from ${JSON.stringify(resolveCore("api-merge.ts"))}
import { pickMachine, routeTarget } from ${JSON.stringify(resolveCore("forward.ts"))}
import { addMachine } from ${JSON.stringify(resolveCore("registry.ts"))}
import { saveLink } from ${JSON.stringify(resolveCore("relay/store.ts"))}
const config = ${relay ? relayHung(server) : SSH_HUNG}
if (config.relay) saveLink(config.relay.id, { secret: "s".repeat(43), server: config.relay.server, hostName: "hung" })
addMachine("hung", config)
const hung = { alias: "hung", ...config }
console.log(JSON.stringify(await (async () => { ${body} })()))
`,
  )
  const { ROVE_MACHINE_TRANSPORT: _transport, ...inherited } = process.env
  const env = {
    ...inherited,
    PATH: `${bin}:${process.env.PATH}`,
    ROVE_HOME_DIR: dir,
    ...(transport === "stdio" ? { ROVE_MACHINE_TRANSPORT: "stdio" } : {}),
  }
  const started = Date.now()
  return await new Promise<{ out: unknown; stderr: string; ms: number }>((resolve, reject) => {
    execFile("bun", [script], { env, encoding: "utf8", timeout: 20_000 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(`exited ${err.code ?? err.signal} after ${Date.now() - started}ms: ${stderr}`))
      resolve({ out: JSON.parse(stdout), stderr, ms: Date.now() - started })
    })
  }).finally(() => {
    killRecorded(pids)
    for (const client of relay?.clients ?? []) client.terminate()
    relay?.close()
  })
}

describe("a machine whose ssh never answers", { timeout: 25_000 }, () => {
  it.concurrent.each(["ssh", "stdio", "relay"] as const)(
    "rove api list exits soon after its deadline instead of waiting on the %s probe it started",
    async (transport) => {
      const run = await runAgainstHungMachine(
        `await mergeTaskList({ tasks: [] }, { machines: () => [hung], deadlineMs: 300, recheck: () => {} })
         const again = performance.now()
         const merged = await mergeTaskList({ tasks: [] }, { machines: () => [hung], recheck: () => {} })
         return { ...merged, againMs: performance.now() - again }`,
        transport,
      )
      expect(run.stderr).toBe("")
      expect(run.out).toMatchObject({ unreachableMachines: ["hung"] })
      expect(run.ms).toBeLessThan(10_000)
      expect((run.out as { againMs: number }).againMs).toBeLessThan(1_000)
    },
  )

  it.concurrent("--machine auto gives up on it after 8s and places the work here", async () => {
    const run = await runAgainstHungMachine("return (await pickMachine(undefined, [hung], undefined, 0)).entry")
    expect(run.stderr).toBe("")
    expect(run.out).toBeNull()
    expect(run.ms).toBeLessThan(15_000)
  })

  it.concurrent(
    "a --task-id found nowhere stops looking after 8s and names the computer that did not answer",
    async () => {
      const run = await runAgainstHungMachine(
        `return routeTarget({ taskId: "elsewhere", isLocalTask: async () => false }).catch((err) => [err.code, err.data.machine])`,
      )
      expect(run.stderr).toBe("")
      expect(run.out).toEqual(["MACHINE_UNREACHABLE", "hung"])
      expect(run.ms).toBeLessThan(15_000)
    },
  )
})
