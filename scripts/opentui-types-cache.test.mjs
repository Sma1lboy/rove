import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

const SCRIPT = fileURLToPath(new URL("./opentui-types-cache.mjs", import.meta.url))
const CORE = "vendor/opentui/packages/core"
const REACT = "vendor/opentui/packages/react"

function git(cwd, ...args) {
  const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
    cwd,
    encoding: "utf8",
  })
  assert.equal(r.status, 0, r.stderr)
}

function write(root, rel, text) {
  mkdirSync(dirname(join(root, rel)), { recursive: true })
  writeFileSync(join(root, rel), text)
}

function cache(root, mode) {
  return spawnSync(process.execPath, [SCRIPT, mode, root], { encoding: "utf8" })
}

function cacheAsync(root, mode) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [SCRIPT, mode, root], { stdio: ["ignore", "pipe", "pipe"] })
    let stdout = ""
    let stderr = ""
    child.stdout.on("data", (chunk) => {
      stdout += chunk
    })
    child.stderr.on("data", (chunk) => {
      stderr += chunk
    })
    child.on("close", (status) => resolve({ status, stdout, stderr }))
  })
}

function checkout() {
  const root = mkdtempSync(join(tmpdir(), "opentui-types-cache-"))
  git(root, "init", "-q")
  write(root, "bun.lock", "lock-1")
  write(root, `${CORE}/src/index.ts`, "export const a = 1\n")
  write(root, `${CORE}/.gitignore`, "dist\n")
  write(root, `${REACT}/.gitignore`, "dist\n")
  const submodule = join(root, "vendor/opentui")
  git(submodule, "init", "-q")
  git(submodule, "add", ".")
  git(submodule, "commit", "-q", "-m", "init")
  return root
}

function build(root) {
  write(root, `${CORE}/dist/index.d.ts`, "export declare const a = 1\n")
  write(root, `${CORE}/dist/lib/x.d.ts`, "export declare const x = 1\n")
  write(root, `${CORE}/dist/index.js`, "not a declaration\n")
  write(root, `${REACT}/dist/src/index.d.ts`, "export declare const r = 1\n")
}

function wipe(root) {
  rmSync(join(root, CORE, "dist"), { recursive: true, force: true })
  rmSync(join(root, REACT, "dist"), { recursive: true, force: true })
}

test("a stored build is restored into a checkout whose dist is gone, declarations only", (t) => {
  const root = checkout()
  t.after(() => rmSync(root, { recursive: true, force: true }))

  assert.equal(cache(root, "restore").status, 1)
  build(root)
  assert.equal(cache(root, "store").status, 0)
  wipe(root)

  assert.equal(cache(root, "restore").status, 0)
  assert.ok(existsSync(join(root, CORE, "dist/index.d.ts")))
  assert.ok(existsSync(join(root, CORE, "dist/lib/x.d.ts")))
  assert.ok(existsSync(join(root, REACT, "dist/src/index.d.ts")))
  assert.ok(!existsSync(join(root, CORE, "dist/index.js")))
})

test("a changed lockfile, a new submodule commit, or uncommitted submodule edits miss the cache", (t) => {
  const root = checkout()
  t.after(() => rmSync(root, { recursive: true, force: true }))
  build(root)
  assert.equal(cache(root, "store").status, 0)
  wipe(root)

  write(root, "bun.lock", "lock-2")
  assert.equal(cache(root, "restore").status, 1)
  write(root, "bun.lock", "lock-1")
  assert.equal(cache(root, "restore").status, 0)
  wipe(root)

  write(root, `${CORE}/src/index.ts`, "export const a = 2\n")
  assert.equal(cache(root, "restore").status, 1)
  build(root)
  assert.equal(cache(root, "store").status, 0)
  wipe(root)
  assert.equal(cache(root, "restore").status, 1)

  git(join(root, "vendor/opentui"), "commit", "-q", "-am", "edit")
  assert.equal(cache(root, "restore").status, 1)
})

test("concurrent stores succeed without leaking tmp dirs and prune ignores active staging dirs", async (t) => {
  const root = checkout()
  t.after(() => rmSync(root, { recursive: true, force: true }))
  build(root)

  const cacheDir = join(root, ".git", "rove-cache", "opentui-types")
  const foreignStaging = join(cacheDir, "deadbeef0000-000000000000.tmp-99999")
  mkdirSync(foreignStaging, { recursive: true })
  writeFileSync(join(foreignStaging, "marker"), "in-progress")

  for (let round = 0; round < 5; round++) {
    write(root, "bun.lock", `lock-race-${round}`)
    const results = await Promise.all(Array.from({ length: 4 }, () => cacheAsync(root, "store")))
    for (const r of results) {
      assert.equal(r.status, 0, r.stderr)
    }
  }

  const entries = readdirSync(cacheDir)
  const tmpEntries = entries.filter((name) => name.includes(".tmp-"))
  const cachedEntries = entries.filter((name) => !name.includes(".tmp-"))
  assert.deepEqual(tmpEntries, ["deadbeef0000-000000000000.tmp-99999"])
  assert.equal(cachedEntries.length, 4)

  wipe(root)
  assert.equal(cache(root, "restore").status, 0)
  assert.ok(existsSync(join(root, CORE, "dist/index.d.ts")))
  assert.ok(existsSync(join(root, REACT, "dist/src/index.d.ts")))

  write(root, `${CORE}/dist/index.d.ts`, "export declare const a = 999\n")
  assert.equal(cache(root, "store").status, 0)
  wipe(root)
  assert.equal(cache(root, "restore").status, 0)
  assert.equal(readFileSync(join(root, CORE, "dist/index.d.ts"), "utf8"), "export declare const a = 1\n")
})

test("an uninitialized empty submodule dir does not fall back to the superproject HEAD", (t) => {
  const root = mkdtempSync(join(tmpdir(), "opentui-types-cache-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  git(root, "init", "-q")
  write(root, "bun.lock", "lock-1")
  git(root, "add", ".")
  git(root, "commit", "-q", "-m", "parent")
  mkdirSync(join(root, "vendor/opentui"), { recursive: true })

  assert.equal(cache(root, "restore").status, 1)
  build(root)
  assert.equal(cache(root, "store").status, 0)
  assert.ok(!existsSync(join(root, ".git", "rove-cache", "opentui-types")))
})
