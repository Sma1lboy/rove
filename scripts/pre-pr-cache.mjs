import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const CACHE_SCHEMA = "pre-pr-cache-v1"
const ENV_KEYS = [
  "NODE_ENV",
  "CI",
  "ROVE_INCLUDE_SOCKET",
  "ROVE_INCLUDE_BEHAVIOR",
  "ROVE_COVERAGE_DAEMON",
  "ROVE_SKIP_DEP_CHECK",
  "BASE_REF",
  "TZ",
  "LC_ALL",
  "LANG",
]
const LINT_PREFIXES = [
  "docs/",
  "packages/rove/",
  "packages/rove-daemon/",
  "packages/rove-core/",
  "packages/rove-client/",
  "packages/rove-api/",
  "packages/rove-plugin-sdk/",
  "packages/rove-bridge/",
  "packages/rove-weixin/",
  "packages/rove-lark/",
  "packages/rove-web/",
]

function sha256File(absPath) {
  try {
    return createHash("sha256").update(readFileSync(absPath)).digest("hex")
  } catch {
    return "missing"
  }
}

function readPkgVersion(root, relPaths) {
  for (const rel of relPaths) {
    const p = join(root, rel)
    if (existsSync(p)) {
      try {
        return JSON.parse(readFileSync(p, "utf8")).version ?? "unknown"
      } catch {}
    }
  }
  return "unknown"
}

function runGit(root, args) {
  const r = spawnSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 << 20 })
  return r.status === 0 ? r.stdout : ""
}

export function buildTreeIndex(root) {
  const entries = new Map()
  const lsOut = runGit(root, ["ls-files", "-s", "-z"])
  for (const rec of lsOut.split("\0")) {
    if (!rec) continue
    const tab = rec.indexOf("\t")
    if (tab < 0) continue
    const meta = rec.slice(0, tab).split(" ")
    const rel = rec.slice(tab + 1)
    entries.set(rel, `blob:${meta[1] ?? ""}:${meta[0] ?? ""}`)
  }
  const dirty = new Set()
  for (const args of [
    ["diff-files", "--name-only", "-z"],
    ["ls-files", "--others", "--exclude-standard", "-z", "--", ":(exclude)packages/rove-desktop/macos/.build"],
  ]) {
    for (const rel of runGit(root, args).split("\0")) {
      if (rel) dirty.add(rel)
    }
  }
  for (const rel of dirty) {
    const abs = join(root, rel)
    entries.set(rel, existsSync(abs) ? `disk:${sha256File(abs)}` : "deleted")
  }
  const opentuiDir = join(root, "vendor", "opentui")
  if (existsSync(join(opentuiDir, ".git"))) {
    const head = runGit(opentuiDir, ["rev-parse", "HEAD"]).trim()
    const subStatus = runGit(opentuiDir, ["status", "--porcelain", "-z"])
    const subHash = createHash("sha256").update(head).update("\0").update(subStatus)
    for (const line of subStatus.split("\0")) {
      if (line.length > 3) {
        const subRel = line.slice(3)
        subHash.update("\0").update(subRel).update(":").update(sha256File(join(opentuiDir, subRel)))
      }
    }
    entries.set("__submodule__/vendor/opentui", `sub:${subHash.digest("hex")}`)
  }
  return [...entries.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
}

export function computeEnvFingerprint(root, env = process.env, toolVersions = null, base = "main", manifests = {}) {
  const bunVer =
    toolVersions?.bun ?? (spawnSync("bun", ["--version"], { cwd: root, encoding: "utf8" }).stdout ?? "").trim()
  const tscVer =
    toolVersions?.tsc ??
    readPkgVersion(root, [
      "packages/rove/node_modules/typescript/package.json",
      "node_modules/typescript/package.json",
    ])
  const tsgoVer = toolVersions?.tsgo ?? readPkgVersion(root, ["node_modules/@typescript/native-preview/package.json"])
  const biomeVer = toolVersions?.biome ?? readPkgVersion(root, ["node_modules/@biomejs/biome/package.json"])
  const baseSha = toolVersions?.baseSha ?? runGit(root, ["rev-parse", "--verify", `origin/${base}`]).trim()
  const mergeBase = toolVersions?.mergeBase ?? runGit(root, ["merge-base", `origin/${base}`, "HEAD"]).trim()
  const h = createHash("sha256")
  h.update(`${CACHE_SCHEMA}\0${process.platform}\0${process.arch}\0${process.version}\0`)
  h.update(`bun:${bunVer}\0tsc:${tscVer}\0tsgo:${tsgoVer}\0biome:${biomeVer}\0`)
  h.update(`base:${base}:${baseSha}\0mergeBase:${mergeBase}\0`)
  for (const k of ENV_KEYS) h.update(`${k}=${env[k] ?? ""}\0`)
  for (const rel of [
    "bun.lock",
    "package.json",
    "scripts/pre-pr.mjs",
    "scripts/pre-pr-checks.mjs",
    "scripts/pre-pr-cache.mjs",
    "scripts/pre-pr-suites.mjs",
    "scripts/pre-pr-typecheck.mjs",
  ]) {
    h.update(`${rel}:${sha256File(join(root, rel))}\0`)
  }
  const envCandidates = [".env", ".env.local", ".env.test"]
  for (const dir of Object.keys(manifests).sort()) {
    for (const f of [".env", ".env.local", ".env.test"]) envCandidates.push(`packages/${dir}/${f}`)
  }
  for (const rel of envCandidates) {
    const abs = join(root, rel)
    if (existsSync(abs)) h.update(`envfile:${rel}:${sha256File(abs)}\0`)
  }
  return h.digest("hex")
}

export function packageClosureDirs(root, manifests, targetDir) {
  const nameToDir = new Map()
  for (const [dir, pkg] of Object.entries(manifests)) {
    if (pkg?.name) nameToDir.set(pkg.name, dir)
  }
  const visited = new Set()
  const queue = [targetDir]
  while (queue.length > 0) {
    const dir = queue.shift()
    if (!dir || visited.has(dir) || !manifests[dir]) continue
    visited.add(dir)
    const pkg = manifests[dir]
    const allDeps = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies }
    for (const dep of Object.keys(allDeps)) {
      const depDir = nameToDir.get(dep)
      if (depDir && !visited.has(depDir)) queue.push(depDir)
    }
    const tsPath = join(root, "packages", dir, "tsconfig.json")
    if (existsSync(tsPath)) {
      try {
        const ts = JSON.parse(readFileSync(tsPath, "utf8"))
        for (const targets of Object.values(ts?.compilerOptions?.paths ?? {})) {
          for (const t of Array.isArray(targets) ? targets : []) {
            const m = /^\.\.\/([^/]+)\//.exec(String(t))
            if (m && manifests[m[1]] && !visited.has(m[1])) queue.push(m[1])
          }
        }
      } catch {}
    }
  }
  return [...visited].sort()
}

export function hashScopedInputs(sortedEntries, envFingerprint, name, match, extraPaths = []) {
  const h = createHash("sha256")
  h.update(`${envFingerprint}\0${name}\0`)
  const extraSet = new Set(extraPaths)
  for (const [rel, val] of sortedEntries) {
    if (extraSet.has(rel) || match(rel)) {
      h.update(rel)
      h.update("\0")
      h.update(val)
      h.update("\0")
    }
  }
  return h.digest("hex")
}

export function parseTypecheckPackages(args) {
  const pkgs = []
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--filter" && args[i + 1]) pkgs.push(args[++i])
  }
  return pkgs
}

export function createPrePrCache(root, manifests, enabled, base = "main") {
  const cacheDir = join(root, ".scratch", "pre-pr-cache")
  if (!enabled) {
    return {
      enabled: false,
      keyFor: () => null,
      has: () => false,
      record: () => {},
      clear: () => {},
      typecheckPlan: (pkgs) => ({ missed: pkgs, keys: new Map() }),
    }
  }
  const tree = buildTreeIndex(root)
  const envFp = computeEnvFingerprint(root, process.env, null, base, manifests)
  const dirByName = new Map(Object.entries(manifests).map(([dir, pkg]) => [pkg?.name, dir]))
  const closureCache = new Map()
  const closureOf = (dir) => {
    if (!closureCache.has(dir)) closureCache.set(dir, packageClosureDirs(root, manifests, dir))
    return closureCache.get(dir)
  }
  const entryFile = (name) => join(cacheDir, `${name.replace(/[^\w.-]+/g, "_")}.json`)

  function has(name, key) {
    if (!key) return false
    const file = entryFile(name)
    if (!existsSync(file)) return false
    try {
      const data = JSON.parse(readFileSync(file, "utf8"))
      return data?.ok === true && data?.key === key
    } catch {
      return false
    }
  }

  function record(name, key, ok) {
    if (!key) return
    const file = entryFile(name)
    if (!ok) {
      if (existsSync(file)) unlinkSync(file)
      return
    }
    mkdirSync(cacheDir, { recursive: true })
    writeFileSync(file, `${JSON.stringify({ key, ok: true, passedAt: new Date().toISOString() })}\n`)
  }

  function clear(name) {
    const file = entryFile(name)
    if (existsSync(file)) unlinkSync(file)
  }

  function pkgMatcher(pkgName) {
    const dir = dirByName.get(pkgName)
    if (!dir) return () => true
    const prefixes = closureOf(dir).map((d) => `packages/${d}/`)
    return (rel) =>
      rel === "__submodule__/vendor/opentui" || prefixes.some((p) => rel.startsWith(p))
  }

  function keyFor(name, kind, target) {
    if (kind === "lint") {
      return hashScopedInputs(
        tree,
        envFp,
        name,
        (rel) => LINT_PREFIXES.some((p) => rel.startsWith(p)),
        ["biome.json", "package.json"],
      )
    }
    if (kind === "comment-gate") {
      return hashScopedInputs(
        tree,
        envFp,
        name,
        (rel) =>
          rel.startsWith("scripts/") ||
          (rel.startsWith("packages/") && !rel.startsWith("packages/rove-plugin-sdk/")),
        ["scripts/comment-gate.mjs"],
      )
    }
    if (kind === "no-silent-catch") {
      return hashScopedInputs(
        tree,
        envFp,
        name,
        (rel) => rel.startsWith("packages/rove/src/tui-react/"),
        ["scripts/no-silent-catch.mjs"],
      )
    }
    if (kind === "changeset-frontmatter") {
      return hashScopedInputs(
        tree,
        envFp,
        name,
        (rel) => rel.startsWith(".changeset/") || /^packages\/[^/]+\/package\.json$/.test(rel),
        ["scripts/check-changeset.mjs"],
      )
    }
    if (kind === "script-tests") {
      return hashScopedInputs(
        tree,
        envFp,
        name,
        (rel) => rel.startsWith("scripts/"),
        [".changeset/changelog.mjs"],
      )
    }
    if (kind === "pkg-test") {
      return hashScopedInputs(tree, envFp, name, pkgMatcher(target))
    }
    if (kind === "typecheck-pkg") {
      return hashScopedInputs(tree, envFp, name, pkgMatcher(target), ["scripts/ensure-sdk.mjs"])
    }
    if (kind === "arch-guards") {
      return hashScopedInputs(tree, envFp, name, () => true)
    }
    return null
  }

  function typecheckPlan(pkgs) {
    const keys = new Map()
    const missed = []
    for (const pkg of pkgs) {
      const k = keyFor(`typecheck:${pkg}`, "typecheck-pkg", pkg)
      keys.set(pkg, k)
      if (!has(`typecheck:${pkg}`, k)) missed.push(pkg)
    }
    return { missed, keys }
  }

  return { enabled: true, keyFor, has, record, clear, typecheckPlan }
}
