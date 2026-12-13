import { spawnSync } from "node:child_process"
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"

const apiMerge = createRequire(import.meta.url).resolve("@sma1lboy/rove-core/machines/api-merge.ts")
const pidFiles: string[] = []

afterEach(() => {
  for (const file of pidFiles.splice(0)) {
    for (const pid of readFileSync(file, "utf8").split("\n").filter(Boolean)) {
      try {
        process.kill(Number(pid), "SIGKILL")
      } catch {}
    }
  }
})

describe("rove api list with a machine whose ssh never answers", () => {
  it.each(["ssh", "stdio"])(
    "exits soon after the deadline instead of waiting on the %s probe it started",
    (transport) => {
      const dir = mkdtempSync(join(tmpdir(), "rove-hung-ssh-"))
      const bin = join(dir, "bin")
      mkdirSync(bin)
      const pids = join(dir, "ssh-pids")
      writeFileSync(pids, "")
      pidFiles.push(pids)
      writeFileSync(join(bin, "ssh"), `#!/bin/sh\necho $$ >> "${pids}"\nexec sleep 600\n`)
      chmodSync(join(bin, "ssh"), 0o755)
      const script = join(dir, "list.ts")
      writeFileSync(
        script,
        `import { mergeTaskList } from ${JSON.stringify(apiMerge)}
const hung = { alias: "hung", host: "hung", auth: { kind: "agent" }, sockets: { daemon: "/r/d.sock", pty: "/r/p.sock" } }
const out = await mergeTaskList({ tasks: [] }, { machines: () => [hung], deadlineMs: 300 })
console.log(JSON.stringify(out))
`,
      )
      const { ROVE_MACHINE_TRANSPORT: _stdio, ...inherited } = process.env
      const env = {
        ...inherited,
        PATH: `${bin}:${process.env.PATH}`,
        ROVE_HOME_DIR: dir,
        ...(transport === "stdio" ? { ROVE_MACHINE_TRANSPORT: "stdio" } : {}),
      }

      const started = Date.now()
      const run = spawnSync("bun", [script], { env, encoding: "utf8", timeout: 15_000 })

      expect(run.stderr).toBe("")
      expect(JSON.parse(run.stdout).unreachableMachines).toEqual(["hung"])
      expect(run.status).toBe(0)
      expect(Date.now() - started).toBeLessThan(10_000)
    },
  )
})
