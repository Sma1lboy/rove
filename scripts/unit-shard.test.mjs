import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

const script = fileURLToPath(new URL("unit-shard.mjs", import.meta.url))
const cwd = fileURLToPath(new URL("../packages/rove", import.meta.url))
const LIMIT_MS = 60_000
let root

before(() => {
  root = mkdtempSync(join(tmpdir(), "unit-shard-test-"))
  for (const dir of ["t", "tmp"]) mkdirSync(join(root, dir))
  writeFileSync(join(root, "vitest.config.mjs"), "export default { test: { globals: true, testTimeout: 60000 } }")
  writeFileSync(join(root, "t/fine.test.mjs"), 'test("ends", () => {})')
  writeFileSync(join(root, "t/red.test.mjs"), 'test("is red", () => expect(1).toBe(2))')
  writeFileSync(
    join(root, "t/stuck.test.mjs"),
    `import { spawn } from "node:child_process"
     import { writeFileSync } from "node:fs"
     test("ends first", () => {})
     test("waits for ever", () => new Promise(() => writeFileSync(${JSON.stringify(join(root, "child"))}, String(spawn("sleep", ["177"]).pid))))`,
  )
  writeFileSync(
    join(root, "limit.mjs"),
    `import { existsSync, readFileSync, readdirSync } from "node:fs"
     const { setTimeout: wait } = globalThis
     const said = [["t/fine.test.mjs", "pass"], ["t/stuck.test.mjs > ends first", "pass"], ["t/stuck.test.mjs > waits for ever", "run"]].map((one) => JSON.stringify(one))
     const notes = () => readdirSync("${root}/tmp").filter((dir) => dir.startsWith("rove-unit-shard-")).map((dir) => readFileSync("${root}/tmp/" + dir + "/notes", "utf8")).join("")
     const stuck = () => existsSync("${root}/child") && said.every((one) => notes().includes(one))
     globalThis.setTimeout = (run, ms) => {
       if (ms !== ${LIMIT_MS}) return wait(run, ms)
       const from = Date.now()
       const look = () => (stuck() || Date.now() - from > ms ? run() : wait(look, 20))
       return wait(look, 20)
     }`,
  )
})
after(() => rmSync(root, { recursive: true, force: true }))

const shard = (hooks, ...files) =>
  spawnSync("node", [...hooks, script, "--root", root, "--config", join(root, "vitest.config.mjs"), ...files], {
    cwd,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, TMPDIR: join(root, "tmp"), ROVE_UNIT_SHARD_LIMIT_MS: String(LIMIT_MS) },
  })

test("the exit code is vitest's own when nothing hangs", () => {
  assert.equal(shard([], "t/fine").status, 0)
  assert.equal(shard([], "t/red").status, 1)
})

const running = (pid) => /^[^Z]/.test(spawnSync("ps", ["-o", "stat=", "-p", pid], { encoding: "utf8" }).stdout.trim())

test("past the limit it is red, names only what had not ended, lists the processes, and leaves none", async () => {
  const { status, stdout } = shard(["--import", pathToFileURL(join(root, "limit.mjs")).href], "t/fine", "t/stuck")
  assert.equal(status, 1)
  const [, names, processes] = stdout.match(/Not finished:\n([\s\S]*?)Processes:\n([\s\S]*)/)
  assert.deepEqual(names.trim().split(/\n\s*/), ["t/stuck.test.mjs", "t/stuck.test.mjs > waits for ever"])
  assert.match(processes, /sleep 177/)
  const pid = readFileSync(join(root, "child"), "utf8")
  for (const until = Date.now() + 10_000; running(pid) && Date.now() < until; )
    await new Promise((next) => setTimeout(next, 20))
  assert.equal(running(pid), false)
})
