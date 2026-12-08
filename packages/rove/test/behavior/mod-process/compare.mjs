import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"

const repo = resolve(import.meta.dirname, "../../../../..")
const evidence = join(repo, "mod-evidence")
mkdirSync(evidence, { recursive: true })
const scenario = process.env.ROVE_MOD_SCENARIO ?? "native"
const entry =
  scenario === "clients"
    ? join(repo, "packages/rove-harness/e2e/mod-windows.mjs")
    : join(import.meta.dirname, "native.mjs")
const child = spawnSync(process.execPath, [entry], {
  cwd: repo,
  env: { ...process.env, ROVE_MOD_REPORT: join(evidence, `head-${scenario}.json`) },
  encoding: "utf8",
  timeout: 240000,
})
writeFileSync(join(evidence, `head-${scenario}.log`), `${child.stdout}\n${child.stderr}`)
console.log(child.stdout, child.stderr)
writeFileSync(
  join(evidence, "revisions.json"),
  JSON.stringify({ head: execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim() }, null, 2),
)
assert.equal(child.status, 0, `${scenario} run failed: ${child.error ?? "see report"}`)
