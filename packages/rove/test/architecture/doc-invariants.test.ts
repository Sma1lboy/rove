import { spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test } from "vitest"

const ROOT = fileURLToPath(new URL("../../../..", import.meta.url))
const filesMatching = (pattern: string, ...paths: string[]): string[] =>
  spawnSync("git", ["grep", "-lE", pattern, "--", ...paths], { cwd: ROOT, encoding: "utf8" })
    .stdout.split("\n")
    .filter(Boolean)

test("rove-daemon never imports rove-core, rove-client or rove-api", () => {
  expect(
    filesMatching("(from|import\\()\\s*[\"']@sma1lboy/rove-(core|client|api)[/\"']", "packages/rove-daemon/src"),
  ).toEqual([])
})

test("a zero display width is never floored to 1", () => {
  expect(filesMatching("(charWidth|displayWidth)\\([^)]*\\)\\s*\\|\\|\\s*1", "packages/*/src")).toEqual([])
})

test("every src/ folder in the ARCHITECTURE.md package map exists under its package", () => {
  const map =
    readFileSync(join(ROOT, "docs/ARCHITECTURE.md"), "utf8").split("## 2. Package map")[1]?.split("\n## ")[0] ?? ""
  let pkg = ""
  const missing: string[] = []
  for (const line of map.split("\n")) {
    pkg = /^- `(packages\/[^/`]+)\/`/.exec(line)?.[1] ?? pkg
    const dir = /^ {2}- `(src\/[^`]+)`/.exec(line)?.[1]
    if (dir && !existsSync(join(ROOT, pkg, dir))) missing.push(`${pkg}/${dir}`)
  }
  expect(map.length).toBeGreaterThan(0)
  expect(missing).toEqual([])
})
