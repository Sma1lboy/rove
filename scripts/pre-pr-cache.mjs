import { execFile, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs"
import { dirname, join, relative, resolve, sep } from "node:path"
import { promisify } from "node:util"
import { SUBMODULES } from "./ensure-submodules.mjs"

const execFileAsync = promisify(execFile)

const CACHE_SCHEMA = "pre-pr-cache-v1"
const SUBMODULE_KEY = "__submodule__/"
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
export const LINT_PREFIXES = [
  "docs/",
  "packages/rove/",
  "packages/rove-daemon/",
  "packages/rove-core/",
  "packages/rove-client/",
  "packages/rove-api/",
  "packages/rove-mod-sdk/",
  "packages/rove-bridge/",
  "packages/rove-weixin/",
  "packages/rove-lark/",
  "packages/rove-web/",
]

export const SOURCE_EXTERNAL_INPUTS = {
  "rove-bridge": ["scripts/voice/"],
  "rove-core": [".agents/skills/rove/"],
  "rove-daemon": ["packages/rove/"],
  "rove-web": ["packages/rove-ios/Sources/RoveMobile/Demo/demo-fixture.json"],
}
export const OWN_EXTERNAL_INPUTS = {
  rove: [
    "packages/rove-web/src/",
    "scripts/install.sh",
    "scripts/update.sh",
    "scripts/throwaway-test-home.mjs",
    "packages/rove-harness/e2e/",
    "docs/API-CONTRACT.md",
  ],
  "rove-bridge": ["docs/examples/themes/", "docs/assets/themes/", "packages/rove-landing/scripts/"],
  "rove-landing": ["docs/examples/themes/", "docs/assets/themes/", "packages/rove-core/src/theme/"],
  "rove-mygo": [
    "packages/rove-android/app/src/main/res/font/",
    "packages/rove-desktop/build/icon.png",
    "vendor/mygo/",
  ],
  "rove-web": ["docs/examples/themes/", "scripts/update.sh"],
}

export function externalInputs(closure, dir) {
  return [...closure.flatMap((d) => SOURCE_EXTERNAL_INPUTS[d] ?? []), ...(OWN_EXTERNAL_INPUTS[dir] ?? [])]
}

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

async function runGitAsync(root, args) {
  try {
    const { stdout } = await execFileAsync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 << 20 })
    return stdout
  } catch {
    return ""
  }
}

function diskEntry(abs, staged) {
  let bytes
  try {
    bytes = readFileSync(abs)
  } catch {
    return "disk:missing"
  }
  const blob = createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex")
  if (staged?.startsWith(`blob:${blob}:`)) return staged
  return `disk:${createHash("sha256").update(bytes).digest("hex")}`
}

const checkedOutSubmodules = (root) =>
  SUBMODULES.map(({ path }) => ({ path, dir: join(root, path) })).filter(({ dir }) => existsSync(join(dir, ".git")))

function assembleTreeIndex(root, lsOut, diffOut, othersOut, submodules) {
  const entries = new Map()
  for (const rec of lsOut.split("\0")) {
    if (!rec) continue
    const tab = rec.indexOf("\t")
    if (tab < 0) continue
    const meta = rec.slice(0, tab).split(" ")
    const rel = rec.slice(tab + 1)
    entries.set(rel, `blob:${meta[1] ?? ""}:${meta[0] ?? ""}`)
  }
  const dirty = new Set()
  for (const out of [diffOut, othersOut]) {
    for (const rel of out.split("\0")) {
      if (rel) dirty.add(rel)
    }
  }
  for (const rel of dirty) {
    const abs = join(root, rel)
    const staged = entries.get(rel)
    entries.set(rel, existsSync(abs) ? diskEntry(abs, staged) : "deleted")
  }
  for (const { path, head, status } of submodules) {
    const subHash = createHash("sha256").update(head).update("\0").update(status)
    for (const line of status.split("\0")) {
      if (line.length > 3) {
        const subRel = line.slice(3)
        subHash
          .update("\0")
          .update(subRel)
          .update(":")
          .update(sha256File(join(root, path, subRel)))
      }
    }
    entries.set(`${SUBMODULE_KEY}${path}`, `sub:${subHash.digest("hex")}`)
  }
  return [...entries.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
}

export function buildTreeIndex(root) {
  const lsOut = runGit(root, ["ls-files", "-s", "-z"])
  const diffOut = runGit(root, ["diff-files", "--name-only", "-z"])
  const othersOut = runGit(root, [
    "ls-files",
    "--others",
    "--exclude-standard",
    "-z",
    "--",
    ":(exclude)packages/rove-desktop/macos/.build",
  ])
  const submodules = checkedOutSubmodules(root).map(({ path, dir }) => ({
    path,
    head: runGit(dir, ["rev-parse", "HEAD"]).trim(),
    status: runGit(dir, ["status", "--porcelain", "-z"]),
  }))
  return assembleTreeIndex(root, lsOut, diffOut, othersOut, submodules)
}

export function computeEnvFingerprint(root, env = process.env, toolVersions = null, base = "main", manifests = {}) {
  const bunVer =
    toolVersions?.bun ??
    globalThis.Bun?.version ??
    (spawnSync("bun", ["--version"], { cwd: root, encoding: "utf8" }).stdout ?? "").trim()
  const tscVer =
    toolVersions?.tsc ??
    readPkgVersion(root, ["packages/rove/node_modules/typescript/package.json", "node_modules/typescript/package.json"])
  const tsgoVer = toolVersions?.tsgo ?? readPkgVersion(root, ["node_modules/@typescript/native-preview/package.json"])
  const biomeVer = toolVersions?.biome ?? readPkgVersion(root, ["node_modules/@biomejs/biome/package.json"])
  const mergeBase = toolVersions?.mergeBase ?? runGit(root, ["merge-base", `origin/${base}`, "HEAD"]).trim()
  const h = createHash("sha256")
  h.update(`${CACHE_SCHEMA}\0${process.platform}\0${process.arch}\0${process.version}\0`)
  h.update(`bun:${bunVer}\0tsc:${tscVer}\0tsgo:${tsgoVer}\0biome:${biomeVer}\0`)
  h.update(`base:${base}\0mergeBase:${mergeBase}\0`)
  for (const k of ENV_KEYS) h.update(`${k}=${env[k] ?? ""}\0`)
  for (const rel of [
    "bun.lock",
    "package.json",
    "scripts/pre-pr.mjs",
    "scripts/pre-pr-checks.mjs",
    "scripts/pre-pr-rove-tests.mjs",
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

export function createPrePrCache(root, manifests, enabled, base = "main", precomputed = null) {
  const cacheDir = join(root, ".scratch", "pre-pr-cache")
  if (!enabled) {
    return {
      enabled: false,
      keyFor: () => null,
      has: () => false,
      record: () => {},
      clear: () => {},
      typecheckPlan: (pkgs) => ({ missed: pkgs, keys: new Map() }),
      recordTypecheck: () => {},
      filePlan: () => ({ unseen: null, commit: () => {} }),
      flush: () => null,
    }
  }
  const tree = precomputed?.tree ?? buildTreeIndex(root)
  const envFp = precomputed?.envFp ?? computeEnvFingerprint(root, process.env, null, base, manifests)
  const dirByName = new Map(Object.entries(manifests).map(([dir, pkg]) => [pkg?.name, dir]))
  const closureCache = new Map()
  const closureOf = (dir) => {
    if (!closureCache.has(dir)) closureCache.set(dir, packageClosureDirs(root, manifests, dir))
    return closureCache.get(dir)
  }
  const entryFile = (name) => join(cacheDir, `${name.replace(/[^\w.-]+/g, "_")}.json`)
  const pending = new Map()
  const put = (name, data) => pending.set(name, `${JSON.stringify(data)}\n`)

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
    if (!ok) return clear(name)
    put(name, { key, ok: true, passedAt: new Date().toISOString() })
  }

  function clear(name) {
    pending.delete(name)
    const file = entryFile(name)
    if (existsSync(file)) unlinkSync(file)
  }

  function flush(treeNow = buildTreeIndex(root)) {
    const same = JSON.stringify(treeNow) === JSON.stringify(tree)
    if (same && pending.size > 0) {
      mkdirSync(cacheDir, { recursive: true })
      for (const [name, text] of pending) writeFileSync(entryFile(name), text)
    }
    const kept = same ? pending.size : 0
    pending.clear()
    return { same, kept }
  }

  function pkgMatcher(pkgName) {
    const dir = dirByName.get(pkgName)
    if (!dir) return () => true
    const closure = closureOf(dir)
    const prefixes = closure.map((d) => `packages/${d}/`)
    prefixes.push(...externalInputs(closure, dir))
    return (rel) => rel.startsWith(SUBMODULE_KEY) || prefixes.some((p) => rel.startsWith(p))
  }

  function keyFor(name, kind, target) {
    if (kind === "no-silent-catch") {
      return hashScopedInputs(tree, envFp, name, (rel) => rel.startsWith("packages/rove/src/tui-react/"), [
        "scripts/no-silent-catch.mjs",
      ])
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
      return hashScopedInputs(tree, envFp, name, (rel) => rel.startsWith("scripts/"), [".changeset/changelog.mjs"])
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
    if (kind === "agent-text") {
      return hashScopedInputs(tree, envFp, name, () => true, ["scripts/agent-text-gate.mjs"])
    }
    if (kind === "submodules") {
      return hashScopedInputs(
        tree,
        envFp,
        name,
        (rel) => rel.startsWith(SUBMODULE_KEY) || SUBMODULES.some(({ path }) => rel === path),
        ["scripts/ensure-submodules.mjs", ".gitmodules"],
      )
    }
    return null
  }

  let treeMap = null
  function programFiles(pkgName) {
    const dir = dirByName.get(pkgName)
    if (!dir) return null
    try {
      const ts = JSON.parse(readFileSync(join(root, "packages", dir, "tsconfig.json"), "utf8"))
      const info = ts?.compilerOptions?.tsBuildInfoFile
      if (!info) return null
      const infoPath = resolve(root, "packages", dir, info)
      const names = JSON.parse(readFileSync(infoPath, "utf8")).fileNames
      if (!Array.isArray(names)) return null
      const rels = names.map((n) =>
        relative(root, resolve(dirname(infoPath), n))
          .split(sep)
          .join("/"),
      )
      if (rels.some((rel) => rel.startsWith("../"))) return null
      return rels.filter((rel) => !rel.split("/").includes("node_modules")).sort()
    } catch {
      return null
    }
  }

  function programKey(pkgName, files) {
    treeMap ??= new Map(tree)
    const fileSet = new Set(files)
    const dirs = new Set([`packages/${dirByName.get(pkgName)}/`])
    for (const rel of files) {
      const pkg = /^packages\/[^/]+\//.exec(rel)
      dirs.add(pkg ? pkg[0] : `${dirname(rel)}/`)
    }
    const listed = (rel) => [...dirs].some((d) => rel.startsWith(d))
    const config = /^packages\/[^/]+\/(package\.json|tsconfig[^/]*\.json)$/
    const h = createHash("sha256")
    h.update(`${envFp}\0typecheck-program\0${pkgName}\0`)
    for (const rel of ["scripts/ensure-sdk.mjs", ...SUBMODULES.map(({ path }) => `${SUBMODULE_KEY}${path}`)])
      h.update(`${rel}:${treeMap.get(rel)}\0`)
    for (const [rel, val] of tree) {
      if (fileSet.has(rel) || (config.test(rel) && listed(rel))) h.update(`${rel}:${val}\0`)
      else if (listed(rel)) h.update(`${rel}\0`)
    }
    for (const rel of files) {
      if (!treeMap.has(rel)) h.update(`${rel}:disk:${sha256File(join(root, rel))}\0`)
    }
    return h.digest("hex")
  }

  function typecheckPlan(pkgs) {
    const keys = new Map()
    const missed = []
    for (const pkg of pkgs) {
      const name = `typecheck:${pkg}`
      keys.set(pkg, keyFor(name, "typecheck-pkg", pkg))
      let hit = has(name, keys.get(pkg))
      if (!hit) {
        try {
          const data = JSON.parse(readFileSync(entryFile(name), "utf8"))
          hit = data?.ok === true && Array.isArray(data.files) && data.key === programKey(pkg, data.files)
        } catch {}
      }
      if (!hit) missed.push(pkg)
    }
    return { missed, keys }
  }

  function filePlan(name, match, configMatch) {
    const files = tree.filter(([rel, val]) => val !== "deleted" && match(rel))
    const cfg = hashScopedInputs(tree, envFp, name, configMatch)
    let unseen = null
    try {
      const data = JSON.parse(readFileSync(entryFile(name), "utf8"))
      if (data?.cfg === cfg) unseen = files.filter(([rel, val]) => data.files[rel] !== val).map(([rel]) => rel)
    } catch {}
    const commit = (ok) => {
      if (!ok) return clear(name)
      put(name, { cfg, files: Object.fromEntries(files) })
    }
    return { unseen, commit }
  }

  function recordTypecheck(pkg, coarseKey, ok) {
    const name = `typecheck:${pkg}`
    const files = ok ? programFiles(pkg) : null
    if (!files) return record(name, coarseKey, ok)
    put(name, { key: programKey(pkg, files), files, ok: true, passedAt: new Date().toISOString() })
  }

  return { enabled: true, keyFor, has, record, clear, typecheckPlan, recordTypecheck, filePlan, flush }
}

export async function createPrePrCacheAsync(root, manifests, enabled, base = "main") {
  if (!enabled) return createPrePrCache(root, manifests, false, base)
  const [lsOut, diffOut, othersOut, mergeBase, submodules] = await Promise.all([
    runGitAsync(root, ["ls-files", "-s", "-z"]),
    runGitAsync(root, ["diff-files", "--name-only", "-z"]),
    runGitAsync(root, [
      "ls-files",
      "--others",
      "--exclude-standard",
      "-z",
      "--",
      ":(exclude)packages/rove-desktop/macos/.build",
    ]),
    runGitAsync(root, ["merge-base", `origin/${base}`, "HEAD"]),
    Promise.all(
      checkedOutSubmodules(root).map(async ({ path, dir }) => {
        const [head, status] = await Promise.all([
          runGitAsync(dir, ["rev-parse", "HEAD"]),
          runGitAsync(dir, ["status", "--porcelain", "-z"]),
        ])
        return { path, head: head.trim(), status }
      }),
    ),
  ])
  const tree = assembleTreeIndex(root, lsOut, diffOut, othersOut, submodules)
  const envFp = computeEnvFingerprint(root, process.env, { mergeBase: mergeBase.trim() }, base, manifests)
  return createPrePrCache(root, manifests, true, base, { tree, envFp })
}
