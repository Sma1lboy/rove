import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"

const script = fileURLToPath(new URL("unit-shard.mjs", import.meta.url))
const cwd = fileURLToPath(new URL("../packages/rove", import.meta.url))
let root

before(() => {
  root = mkdtempSync(join(tmpdir(), "unit-shard-test-"))
  mkdirSync(join(root, "t"))
  writeFileSync(join(root, "vitest.config.mjs"), "export default { test: { globals: true, testTimeout: 60000 } }")
  writeFileSync(join(root, "t/fine.test.mjs"), 'test("ends", () => {})')
  writeFileSync(join(root, "t/red.test.mjs"), 'test("is red", () => expect(1).toBe(2))')
  writeFileSync(
    join(root, "t/stuck.test.mjs"),
    `import { spawn } from "node:child_process"
     test("ends first", () => {})
     test("waits for ever", () => new Promise(() => { const c = spawn("sleep", ["177"]); console.log("child=" + c.pid + ".") }))`,
  )
})
after(() => rmSync(root, { recursive: true, force: true }))

const shard = (limitMs, ...files) =>
  spawnSync("node", [script, "--root", root, "--config", join(root, "vitest.config.mjs"), ...files], {
    cwd,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, ROVE_UNIT_SHARD_LIMIT_MS: String(limitMs) },
  })

test("the exit code is vitest's own when nothing hangs", () => {
  assert.equal(shard(60_000, "t/fine").status, 0)
  assert.equal(shard(60_000, "t/red").status, 1)
})

test("past the limit it is red, names only what had not ended, lists the processes, and leaves none", () => {
  const { status, stdout } = shard(8000, "t/fine", "t/stuck")
  assert.equal(status, 1)
  const [, names, processes] = stdout.match(/Not finished:\n([\s\S]*?)Processes:\n([\s\S]*)/)
  assert.deepEqual(names.trim().split(/\n\s*/), ["t/stuck.test.mjs", "t/stuck.test.mjs > waits for ever"])
  assert.match(processes, /sleep 177/)
  const pid = Number(stdout.match(/child=(\d+)\./)[1])
  assert.throws(() => process.kill(pid, 0), /ESRCH/)
})
