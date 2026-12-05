import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { SESSION_ENV } from "./strip-rove-session-env.mjs"

const ROOT = fileURLToPath(new URL("..", import.meta.url))
const leaked = Object.fromEntries(SESSION_ENV.map((k) => [k, "/leaked"]))

test("a child of pre-pr sees none of the Rove session variables", () => {
  const tmp = mkdtempSync(join(tmpdir(), "rove-env-child-"))
  try {
    const child = join(tmp, "child.mjs")
    writeFileSync(child, `process.stdout.write(JSON.stringify(${JSON.stringify(SESSION_ENV)}.filter((k) => k in process.env)))\n`)
    const parent = join(tmp, "parent.mjs")
    writeFileSync(
      parent,
      `import "${join(ROOT, "scripts", "strip-rove-session-env.mjs")}"\nimport { execFileSync } from "node:child_process"\nprocess.stdout.write(execFileSync(process.execPath, [${JSON.stringify(child)}]))\n`,
    )
    const out = execFileSync(process.execPath, [parent], { env: { ...process.env, ...leaked }, encoding: "utf8" })
    assert.equal(out, "[]")
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
  assert.match(readFileSync(join(ROOT, "scripts", "pre-pr.mjs"), "utf8"), /^import "\.\/strip-rove-session-env\.mjs"$/m)
})

test("every bun test package drops them before its tests run", { skip: !spawnSync("bun", ["--version"]).stdout }, () => {
  const dirs = readdirSync(join(ROOT, "packages")).filter((dir) => {
    try {
      const pkg = JSON.parse(readFileSync(join(ROOT, "packages", dir, "package.json"), "utf8"))
      return /^bun test\b/.test(pkg.scripts?.test ?? "") || dir === "rove"
    } catch {
      return false
    }
  })
  assert.ok(dirs.length >= 5, `found ${dirs}`)
  const tmp = mkdtempSync(join(tmpdir(), "rove-env-probe-"))
  try {
    const probe = join(tmp, "probe.test.ts")
    writeFileSync(
      probe,
      `import { expect, test } from "bun:test"\ntest("probe", () => expect(${JSON.stringify(SESSION_ENV)}.filter((k) => k in process.env)).toEqual([]))\n`,
    )
    for (const dir of dirs) {
      const r = spawnSync("bun", ["test", probe], {
        cwd: join(ROOT, "packages", dir),
        env: { ...process.env, ...leaked },
        encoding: "utf8",
      })
      assert.equal(r.status, 0, `${dir}: ${r.stderr}`)
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
})
