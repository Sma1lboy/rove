import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, rmSync } from "node:fs"
import { delimiter } from "node:path"
import { test } from "node:test"
import { pathWithRealGit } from "./pre-pr-env.mjs"

const MODULE = new URL("./pre-pr-env.mjs", import.meta.url).href
const REAL = "/Applications/Xcode.app/Contents/Developer/usr/bin"
const path = (...dirs) => dirs.join(delimiter)

test("the real git goes in front of the Xcode forwarder only when the forwarder is the git that would run", () => {
  const has = (...dirs) => ({ hasGit: (dir) => dirs.includes(dir), realGitDir: () => REAL })
  assert.equal(pathWithRealGit(path("/a", "/usr/bin", "/bin"), has("/usr/bin")), path("/a", REAL, "/usr/bin", "/bin"))
  const brew = path("/opt/homebrew/bin", "/usr/bin")
  assert.equal(pathWithRealGit(brew, has("/opt/homebrew/bin", "/usr/bin")), brew)
  assert.equal(pathWithRealGit("/usr/bin", { ...has("/usr/bin"), realGitDir: () => null }), "/usr/bin")
  assert.equal(pathWithRealGit("/a", has()), "/a")
})

test("a run gets its own temp directory and removes only that one, also when stopped by a signal", { skip: process.platform === "win32" }, () => {
  for (const [end, status] of [["process.exit(3)", 3], ["process.kill(process.pid, 'SIGTERM'); setInterval(() => {}, 1000)", 143]]) {
    const code = `import { useOwnTemp } from ${JSON.stringify(MODULE)}
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
const other = mkdtempSync(join(tmpdir(), "rove-other-"))
const dir = useOwnTemp()
const inside = mkdtempSync(join(tmpdir(), "leaked-home-"))
console.log(JSON.stringify({ other, dir, inside }))
${end}`
    const run = spawnSync(process.execPath, ["--input-type=module", "-e", code], { encoding: "utf8" })
    const { other, dir, inside } = JSON.parse(run.stdout)
    try {
      assert.equal(run.status, status)
      assert.ok(inside.startsWith(`${dir}/`))
      assert.equal(existsSync(dir), false)
      assert.equal(existsSync(other), true)
    } finally {
      rmSync(other, { recursive: true, force: true })
    }
  }
})
