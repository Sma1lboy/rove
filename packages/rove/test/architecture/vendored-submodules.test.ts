import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test } from "vitest"

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url))
const WORKFLOWS = join(ROOT, ".github", "workflows")
const read = (path: string) => readFileSync(join(ROOT, path), "utf8")
const workspaces: string[] = JSON.parse(read("package.json")).workspaces
const vendored = [...read(".gitmodules").matchAll(/path = (vendor\/\S+)/g)]
  .map(([, path = ""]) => path)
  .filter((path) => workspaces.some((workspace) => workspace.startsWith(`${path}/`)))

test("every workflow job that installs the workspace checks out every submodule holding a workspace first", () => {
  expect(vendored).toContain("vendor/relay-kit")
  const bare: string[] = []
  let installing = 0
  for (const file of readdirSync(WORKFLOWS).filter((name) => name.endsWith(".yml"))) {
    const jobs = readFileSync(join(WORKFLOWS, file), "utf8").split(/^jobs:$/m)[1] ?? ""
    for (const job of jobs.split(/^(?= {2}[\w-]+:\s*$)/m)) {
      const code = job.replace(/^\s*#.*$/gm, "")
      const install = code.search(/\bbun install --frozen-lockfile/)
      if (install < 0) continue
      installing++
      const before = code.slice(0, install)
      const got = /submodule update --init --depth 1 (.+)/.exec(before)?.[1]?.split(/\s+/) ?? []
      if (!vendored.every((path) => got.includes(path))) bare.push(`${file}: ${job.trim().split(":")[0]}`)
    }
  }
  expect(installing).toBeGreaterThan(20)
  expect(bare).toEqual([])
})

test("a change of a submodule holding a workspace starts a next build", () => {
  const next = read(".github/workflows/next.yml")
  const shipped = /SHIPPED: >-\n((?: {4}.*\n)+)/.exec(next)?.[1]?.split(/\s+/) ?? []
  for (const path of vendored) {
    expect(next).toContain(`- "${path}"`)
    expect(shipped).toContain(path)
  }
})

test("a checkout without the submodules is told the command that fetches them", async () => {
  const { missingSubmodules } = await import(new URL("scripts/ensure-submodules.mjs", `file://${ROOT}`).href)
  const root = mkdtempSync(join(tmpdir(), "rove-submodules-"))
  try {
    expect(missingSubmodules(root)).toContain("git submodule update --init vendor/opentui vendor/relay-kit")
    for (const name of ["core", "react"]) {
      mkdirSync(join(root, "vendor/opentui/packages", name), { recursive: true })
      writeFileSync(join(root, "vendor/opentui/packages", name, "package.json"), "{}")
    }
    expect(missingSubmodules(root)).toContain("git submodule update --init vendor/relay-kit")
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
  expect(spawnSync("node", ["scripts/ensure-submodules.mjs", "--present"], { cwd: ROOT }).status).toBe(0)
})
