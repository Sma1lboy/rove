import { execFile } from "node:child_process"
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

const resolveCore = (path: string) => createRequire(import.meta.url).resolve(`@sma1lboy/rove-core/machines/${path}`)
function killRecorded(pidFile: string): void {
  for (const pid of readFileSync(pidFile, "utf8").split("\n").filter(Boolean)) {
    try {
      process.kill(Number(pid), "SIGKILL")
    } catch {}
  }
}

const HUNG = `{ host: "hung", auth: { kind: "agent" }, sockets: { daemon: "/r/d.sock", pty: "/r/p.sock" } }`

async function runAgainstHungMachine(
  body: string,
  transport: "ssh" | "stdio" = "ssh",
): Promise<{ out: unknown; stderr: string; ms: number }> {
  const dir = mkdtempSync(join(tmpdir(), "rove-hung-ssh-"))
  const bin = join(dir, "bin")
  mkdirSync(bin)
  const pids = join(dir, "ssh-pids")
  writeFileSync(pids, "")
  writeFileSync(join(bin, "ssh"), `#!/bin/sh\necho $$ >> "${pids}"\nexec sleep 600\n`)
  chmodSync(join(bin, "ssh"), 0o755)
  const script = join(dir, "run.ts")
  writeFileSync(
    script,
    `import { mergeTaskList } from ${JSON.stringify(resolveCore("api-merge.ts"))}
import { pickMachine, routeTarget } from ${JSON.stringify(resolveCore("forward.ts"))}
import { addMachine } from ${JSON.stringify(resolveCore("registry.ts"))}
const config = ${HUNG}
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
  }).finally(() => killRecorded(pids))
}

describe("a machine whose ssh never answers", { timeout: 25_000 }, () => {
  it.concurrent.each(["ssh", "stdio"] as const)(
    "rove api list exits soon after its deadline instead of waiting on the %s probe it started",
    async (transport) => {
      const run = await runAgainstHungMachine(
        "return mergeTaskList({ tasks: [] }, { machines: () => [hung], deadlineMs: 300 })",
        transport,
      )
      expect(run.stderr).toBe("")
      expect(run.out).toMatchObject({ unreachableMachines: ["hung"] })
      expect(run.ms).toBeLessThan(10_000)
    },
  )

  it.concurrent("--machine auto gives up on it after 8s and places the work here", async () => {
    const run = await runAgainstHungMachine("return (await pickMachine(undefined, [hung], undefined, 0)).entry")
    expect(run.stderr).toBe("")
    expect(run.out).toBeNull()
    expect(run.ms).toBeLessThan(15_000)
  })

  it.concurrent("a --task-id found nowhere stops looking for it there after 8s", async () => {
    const run = await runAgainstHungMachine(
      `return routeTarget({ taskId: "elsewhere", isLocalTask: async () => false })`,
    )
    expect(run.stderr).toBe("")
    expect(run.out).toBeNull()
    expect(run.ms).toBeLessThan(15_000)
  })
})
