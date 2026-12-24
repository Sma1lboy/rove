import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import {
  buildTreeIndex,
  computeEnvFingerprint,
  createPrePrCache,
  hashScopedInputs,
  packageClosureDirs,
  parseTypecheckPackages,
} from "./pre-pr-cache.mjs"

function makeRepo() {
  const dir = mkdtempSync(join(tmpdir(), "rove-cache-test-"))
  const git = (...args) =>
    execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd: dir, stdio: "pipe" })
  git("init", "-q")
  mkdirSync(join(dir, "packages", "a", "src"), { recursive: true })
  mkdirSync(join(dir, "packages", "b", "src"), { recursive: true })
  mkdirSync(join(dir, "scripts"), { recursive: true })
  writeFileSync(join(dir, "bun.lock"), "{}\n")
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "root" }))
  writeFileSync(join(dir, "scripts", "pre-pr.mjs"), "")
  writeFileSync(join(dir, "scripts", "pre-pr-checks.mjs"), "")
  writeFileSync(join(dir, "scripts", "pre-pr-cache.mjs"), "")
  writeFileSync(join(dir, "scripts", "no-silent-catch.mjs"), "v1\n")
  writeFileSync(join(dir, "packages", "a", "package.json"), JSON.stringify({ name: "pkg-a" }))
  writeFileSync(join(dir, "packages", "a", "src", "index.ts"), "export const a = 1\n")
  writeFileSync(
    join(dir, "packages", "b", "package.json"),
    JSON.stringify({ name: "pkg-b", dependencies: { "pkg-a": "workspace:*" } }),
  )
  writeFileSync(join(dir, "packages", "b", "src", "index.ts"), "export const b = 2\n")
  git("add", ".")
  git("commit", "-qm", "init")
  return dir
}

test("computeEnvFingerprint changes when bun, tsc, biome version or env vars change", () => {
  const dir = makeRepo()
  try {
    const base = computeEnvFingerprint(dir, { NODE_ENV: "" }, { bun: "1.4.2", tsc: "5.8.2", biome: "1.9.4" })
    assert.notEqual(
      base,
      computeEnvFingerprint(dir, { NODE_ENV: "" }, { bun: "1.4.3", tsc: "5.8.2", biome: "1.9.4" }),
    )
    assert.notEqual(
      base,
      computeEnvFingerprint(dir, { NODE_ENV: "" }, { bun: "1.4.2", tsc: "5.9.0", biome: "1.9.4" }),
    )
    assert.notEqual(
      base,
      computeEnvFingerprint(dir, { NODE_ENV: "" }, { bun: "1.4.2", tsc: "5.8.2", biome: "2.0.0" }),
    )
    assert.notEqual(
      base,
      computeEnvFingerprint(dir, { NODE_ENV: "production" }, { bun: "1.4.2", tsc: "5.8.2", biome: "1.9.4" }),
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("editing a transitive dependency invalidates downstream package hash but not unrelated packages", () => {
  const dir = makeRepo()
  try {
    const manifests = {
      a: { name: "pkg-a" },
      b: { name: "pkg-b", dependencies: { "pkg-a": "workspace:*" } },
    }
    assert.deepEqual(packageClosureDirs(dir, manifests, "b"), ["a", "b"])
    assert.deepEqual(packageClosureDirs(dir, manifests, "a"), ["a"])

    const cache1 = createPrePrCache(dir, manifests, true)
    const keyA1 = cache1.keyFor("typecheck:pkg-a", "typecheck-pkg", "pkg-a")
    const keyB1 = cache1.keyFor("typecheck:pkg-b", "typecheck-pkg", "pkg-b")
    cache1.record("typecheck:pkg-a", keyA1, true)
    cache1.record("typecheck:pkg-b", keyB1, true)
    cache1.flush()
    assert.equal(cache1.has("typecheck:pkg-a", keyA1), true)
    assert.equal(cache1.has("typecheck:pkg-b", keyB1), true)

    writeFileSync(join(dir, "packages", "b", "src", "index.ts"), "export const b = 3\n")
    const cache2 = createPrePrCache(dir, manifests, true)
    const keyA2 = cache2.keyFor("typecheck:pkg-a", "typecheck-pkg", "pkg-a")
    const keyB2 = cache2.keyFor("typecheck:pkg-b", "typecheck-pkg", "pkg-b")
    assert.equal(keyA2, keyA1)
    assert.notEqual(keyB2, keyB1)
    assert.equal(cache2.has("typecheck:pkg-a", keyA2), true)
    assert.equal(cache2.has("typecheck:pkg-b", keyB2), false)

    writeFileSync(join(dir, "packages", "a", "src", "index.ts"), "export const a = 9\n")
    const cache3 = createPrePrCache(dir, manifests, true)
    assert.equal(cache3.has("typecheck:pkg-a", cache3.keyFor("typecheck:pkg-a", "typecheck-pkg", "pkg-a")), false)
    assert.equal(cache3.has("typecheck:pkg-b", cache3.keyFor("typecheck:pkg-b", "typecheck-pkg", "pkg-b")), false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("cache only stores green results, red clears prior entries, and disabled mode always misses", () => {
  const dir = makeRepo()
  try {
    const manifests = { a: { name: "pkg-a" } }
    const cache = createPrePrCache(dir, manifests, true)
    const key = cache.keyFor("no silent catch", "no-silent-catch")
    cache.record("no silent catch", key, false)
    assert.equal(cache.has("no silent catch", key), false)
    assert.equal(existsSync(join(dir, ".scratch", "pre-pr-cache", "no_silent_catch.json")), false)

    cache.record("no silent catch", key, true)
    cache.flush()
    assert.equal(cache.has("no silent catch", key), true)

    cache.record("no silent catch", key, false)
    assert.equal(cache.has("no silent catch", key), false)

    const disabled = createPrePrCache(dir, manifests, false)
    assert.equal(disabled.has("no silent catch", key), false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("editing a check script itself invalidates that check's cache key", () => {
  const dir = makeRepo()
  try {
    const tree1 = buildTreeIndex(dir)
    const k1 = hashScopedInputs(tree1, "fp", "no silent catch", () => false, ["scripts/no-silent-catch.mjs"])
    writeFileSync(join(dir, "scripts", "no-silent-catch.mjs"), "v2\n")
    const tree2 = buildTreeIndex(dir)
    const k2 = hashScopedInputs(tree2, "fp", "no silent catch", () => false, ["scripts/no-silent-catch.mjs"])
    assert.notEqual(k1, k2)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("parseTypecheckPackages extracts every --filter package name", () => {
  assert.deepEqual(parseTypecheckPackages(["--filter", "@sma1lboy/rove", "--filter", "rove-web", "typecheck"]), [
    "@sma1lboy/rove",
    "rove-web",
  ])
})

test("computeEnvFingerprint ignores origin/main advancing alone but invalidates on a new merge-base, bun.lock edit, gitignored .env edit, and dependency patch", () => {
  const dir = makeRepo()
  try {
    const tv = { bun: "1.4.2", tsc: "5.8.2", biome: "1.9.4", mergeBase: "aaa" }
    const fp1 = computeEnvFingerprint(dir, {}, tv, "main", { a: { name: "pkg-a" } })
    const git = (...args) =>
      execFileSync("git", ["-c", "user.email=t@t", "-c", "user.name=t", ...args], { cwd: dir, encoding: "utf8" }).trim()
    const live = { bun: "1.4.2", tsc: "5.8.2", biome: "1.9.4" }
    const head = git("rev-parse", "HEAD")
    git("update-ref", "refs/remotes/origin/main", head)
    const onBase = computeEnvFingerprint(dir, {}, live, "main", {})
    git("update-ref", "refs/remotes/origin/main", git("commit-tree", "-p", head, "-m", "main moves", `${head}^{tree}`))
    assert.equal(onBase, computeEnvFingerprint(dir, {}, live, "main", {}))
    git("merge", "-q", "--ff-only", "origin/main")
    assert.notEqual(onBase, computeEnvFingerprint(dir, {}, live, "main", {}))
    assert.notEqual(fp1, computeEnvFingerprint(dir, {}, { ...tv, mergeBase: "bbb" }, "main", { a: { name: "pkg-a" } }))

    writeFileSync(join(dir, ".env"), "FOO=1\n")
    const fpEnv1 = computeEnvFingerprint(dir, {}, tv, "main", { a: { name: "pkg-a" } })
    assert.notEqual(fp1, fpEnv1)
    writeFileSync(join(dir, ".env"), "FOO=2\n")
    assert.notEqual(fpEnv1, computeEnvFingerprint(dir, {}, tv, "main", { a: { name: "pkg-a" } }))

    writeFileSync(join(dir, "bun.lock"), '{"updated":true}\n')
    const fpLock = computeEnvFingerprint(dir, {}, tv, "main", { a: { name: "pkg-a" } })
    assert.notEqual(fpEnv1, fpLock)
    mkdirSync(join(dir, "patches"))
    writeFileSync(join(dir, "patches", "a.patch"), "+1\n")
    assert.notEqual(fpLock, computeEnvFingerprint(dir, {}, tv, "main", { a: { name: "pkg-a" } }))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("a typecheck entry stays valid until a file in its program, its config, or its directory listing changes", () => {
  const dir = makeRepo()
  try {
    const manifests = { a: { name: "pkg-a" }, b: { name: "pkg-b", dependencies: { "pkg-a": "workspace:*" } } }
    const info = join(dir, ".scratch", "tsc", "b.tsbuildinfo")
    mkdirSync(join(dir, ".scratch", "tsc"), { recursive: true })
    writeFileSync(join(dir, ".gitignore"), ".scratch/\n")
    writeFileSync(
      join(dir, "packages", "b", "tsconfig.json"),
      JSON.stringify({ compilerOptions: { tsBuildInfoFile: "../../.scratch/tsc/b.tsbuildinfo" } }),
    )
    writeFileSync(
      info,
      JSON.stringify({ fileNames: ["../../packages/b/src/index.ts", "../../node_modules/x/index.d.ts"] }),
    )
    const missed = () => createPrePrCache(dir, manifests, true).typecheckPlan(["pkg-b"]).missed
    const cache = createPrePrCache(dir, manifests, true)
    cache.recordTypecheck("pkg-b", cache.typecheckPlan(["pkg-b"]).keys.get("pkg-b"), true)
    cache.flush()
    assert.deepEqual(missed(), [])

    writeFileSync(join(dir, "packages", "a", "src", "index.ts"), "export const a = 2\n")
    assert.deepEqual(missed(), [], "a file outside the program does not invalidate")
    writeFileSync(join(dir, "packages", "b", "src", "index.ts"), "export const b = 3\n")
    assert.deepEqual(missed(), ["pkg-b"], "a program file does")
    writeFileSync(join(dir, "packages", "b", "src", "index.ts"), "export const b = 2\n")
    assert.deepEqual(missed(), [])
    writeFileSync(join(dir, "packages", "b", "src", "new.ts"), "export const n = 1\n")
    assert.deepEqual(missed(), ["pkg-b"], "a new file beside the program does")
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("a file plan lists only files not yet passed, and starts over on a red run or a config change", () => {
  const dir = makeRepo()
  try {
    const plan = () => {
      const cache = createPrePrCache(dir, {}, true)
      const p = cache.filePlan(
        "lint",
        (rel) => rel.startsWith("packages/"),
        (rel) => rel === "package.json",
      )
      return { unseen: p.unseen, commit: (ok) => (p.commit(ok), cache.flush()) }
    }
    assert.equal(plan().unseen, null)
    plan().commit(true)
    assert.deepEqual(plan().unseen, [])

    writeFileSync(join(dir, "packages", "a", "src", "index.ts"), "export const a = 3\n")
    writeFileSync(join(dir, "packages", "a", "src", "new.ts"), "export const n = 1\n")
    rmSync(join(dir, "packages", "b", "src", "index.ts"))
    assert.deepEqual(plan().unseen, ["packages/a/src/index.ts", "packages/a/src/new.ts"])

    plan().commit(false)
    assert.equal(plan().unseen, null)

    plan().commit(true)
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "root2" }))
    assert.equal(plan().unseen, null)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("a green result is not kept when the tree changed while the check ran", () => {
  const dir = makeRepo()
  try {
    const cache = createPrePrCache(dir, {}, true)
    const key = cache.keyFor("no silent catch", "no-silent-catch", null)
    cache.record("no silent catch", key, true)
    writeFileSync(join(dir, "scripts", "no-silent-catch.mjs"), "edited mid-run\n")
    assert.deepEqual(cache.flush(), { same: false, kept: 0 })
    writeFileSync(join(dir, "scripts", "no-silent-catch.mjs"), "v1\n")
    assert.equal(createPrePrCache(dir, {}, true).has("no silent catch", key), false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("a result warmed earlier is not used once a file it covers changes", () => {
  const dir = makeRepo()
  try {
    const warm = createPrePrCache(dir, {}, true)
    warm.record("no silent catch", warm.keyFor("no silent catch", "no-silent-catch", null), true)
    assert.equal(warm.flush().kept, 1)
    writeFileSync(join(dir, "scripts", "no-silent-catch.mjs"), "v2\n")
    const now = createPrePrCache(dir, {}, true)
    assert.equal(now.has("no silent catch", now.keyFor("no silent catch", "no-silent-catch", null)), false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
