import { execFileSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { dirname, posix } from "node:path"
import { fileURLToPath } from "node:url"
import { expect, test } from "vitest"

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url))
const CACHE_MODULE = new URL("../../../../scripts/pre-pr-cache.mjs", import.meta.url).href
const UNCACHED = new Set(["rove-harness"])
const WHOLE_TREE_KEY = "packages/rove/test/architecture/"
const REPO_PATH = /["'`]((?:docs|scripts|packages|vendor|\.agents)\/[^"'`$\s]*)/g
const RELATIVE = /["'`]((?:\.\.\/)*\.\.)(\/[^"'`$\s]*)?(?=["'`$])/g

type CacheModule = {
  SOURCE_EXTERNAL_INPUTS: Record<string, string[]>
  externalInputs: (closure: string[], dir: string) => string[]
  packageClosureDirs: (root: string, manifests: Record<string, unknown>, dir: string) => string[]
}

function manifests(): Record<string, { name?: string; scripts?: Record<string, string> }> {
  const out: Record<string, { name?: string; scripts?: Record<string, string> }> = {}
  const listed = execFileSync("git", ["ls-files", "packages/*/package.json"], { cwd: ROOT, encoding: "utf8" })
  for (const rel of listed.split("\n").filter(Boolean)) {
    out[rel.split("/")[1] as string] = JSON.parse(readFileSync(`${ROOT}${rel}`, "utf8"))
  }
  return out
}

test("every path a cached package reads outside its own directory is part of its pre-pr cache key", async () => {
  const { SOURCE_EXTERNAL_INPUTS, externalInputs, packageClosureDirs } = (await import(CACHE_MODULE)) as CacheModule
  const pkgs = manifests()
  const keyed = Object.keys(pkgs).filter(
    (dir) => (pkgs[dir]?.scripts?.test || pkgs[dir]?.scripts?.typecheck) && !UNCACHED.has(pkgs[dir]?.name ?? dir),
  )
  const scanned = new Set(keyed.flatMap((dir) => packageClosureDirs(ROOT, pkgs, dir)))
  const files = execFileSync("git", ["ls-files", "packages"], { cwd: ROOT, encoding: "utf8" })
    .split("\n")
    .filter((f) => /\.(m?[jt]sx?)$/.test(f) && scanned.has(f.split("/")[1] as string) && !f.startsWith(WHOLE_TREE_KEY))

  const uncovered = new Set<string>()
  for (const file of files) {
    const dir = file.split("/")[1] as string
    const closure = packageClosureDirs(ROOT, pkgs, dir)
    const inputs = [
      ...closure.map((d) => `packages/${d}/`),
      ...(file.startsWith(`packages/${dir}/src/`)
        ? closure.flatMap((d) => SOURCE_EXTERNAL_INPUTS[d] ?? [])
        : externalInputs(closure, dir)),
    ]
    const covered = (target: string) =>
      !existsSync(`${ROOT}${target}`) ||
      target.startsWith("vendor/opentui/") ||
      inputs.some((p) => target === p.replace(/\/$/, "") || target.startsWith(p))
    const text = readFileSync(`${ROOT}${file}`, "utf8")
    let readsRepoRoot = false
    for (const m of text.matchAll(RELATIVE)) {
      const rel = `${m[1]}${m[2] ?? ""}`
      for (const from of [dirname(file), file]) {
        const target = posix.normalize(posix.join(from, rel)).replace(/\/$/, "")
        if (target.startsWith("..")) continue
        if (target === "." || target === "packages") readsRepoRoot = true
        else if (!covered(target)) uncovered.add(`${file} -> ${target}`)
      }
    }
    if (readsRepoRoot) {
      for (const m of text.matchAll(REPO_PATH)) {
        const target = (m[1] as string).replace(/\/$/, "")
        if (!covered(target)) uncovered.add(`${file} -> ${target}`)
      }
    }
  }
  expect([...uncovered], "add these to SOURCE_ or OWN_EXTERNAL_INPUTS in scripts/pre-pr-cache.mjs").toEqual([])
})
