#!/usr/bin/env node

import { spawnSync } from "node:child_process"
import { createHash, randomBytes } from "node:crypto"
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const SUBMODULE = "vendor/opentui"
const PACKAGES = [
  { slug: "core", dist: "vendor/opentui/packages/core/dist", entry: "index.d.ts" },
  { slug: "react", dist: "vendor/opentui/packages/react/dist", entry: "src/index.d.ts" },
]
const KEEP = 4
const DECLARATION = /\.d\.[cm]?ts(\.map)?$/

function git(args, cwd) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" })
  return r.status === 0 ? r.stdout.trim() : null
}

function cacheKey(root) {
  const submodule = join(root, SUBMODULE)
  if (!existsSync(join(submodule, ".git"))) return null
  const sha = git(["rev-parse", "HEAD"], submodule)
  const lockfile = join(root, "bun.lock")
  if (!sha || !existsSync(lockfile)) return null
  if (git(["status", "--porcelain"], submodule) !== "") return null
  const deps = createHash("sha256").update(readFileSync(lockfile)).digest("hex")
  return `${sha.slice(0, 12)}-${deps.slice(0, 12)}`
}

function cacheRoot(root) {
  const common = git(["rev-parse", "--path-format=absolute", "--git-common-dir"], root)
  return common ? join(common, "rove-cache", "opentui-types") : null
}

function hasCachedEntries(dir) {
  return PACKAGES.every((pkg) => existsSync(join(dir, pkg.slug, pkg.entry)))
}

function copyDeclarations(from, to) {
  cpSync(from, to, {
    recursive: true,
    force: true,
    filter: (source) => statSync(source).isDirectory() || DECLARATION.test(source),
  })
}

function restore(root, dir) {
  if (!hasCachedEntries(dir)) return false
  try {
    for (const pkg of PACKAGES) copyDeclarations(join(dir, pkg.slug), join(root, pkg.dist))
    return PACKAGES.every((pkg) => existsSync(join(root, pkg.dist, pkg.entry)))
  } catch {
    return false
  }
}

function store(root, dir) {
  if (!PACKAGES.every((pkg) => existsSync(join(root, pkg.dist, pkg.entry)))) return false
  if (hasCachedEntries(dir)) return false
  const staging = `${dir}.tmp-${process.pid}-${randomBytes(4).toString("hex")}`
  try {
    mkdirSync(staging, { recursive: true })
    for (const pkg of PACKAGES) copyDeclarations(join(root, pkg.dist), join(staging, pkg.slug))
    if (hasCachedEntries(dir)) return false
    renameSync(staging, dir)
    return true
  } catch {
    return false
  } finally {
    try {
      rmSync(staging, { recursive: true, force: true })
    } catch {}
  }
}

function prune(parent, keep) {
  let names
  try {
    names = readdirSync(parent)
  } catch {
    return
  }
  const entries = []
  for (const name of names) {
    if (name.includes(".tmp-")) continue
    const path = join(parent, name)
    try {
      entries.push({ path, at: statSync(path).mtimeMs })
    } catch {}
  }
  entries.sort((a, b) => b.at - a.at)
  for (const entry of entries.slice(keep)) {
    try {
      rmSync(entry.path, { recursive: true, force: true })
    } catch {}
  }
}

const mode = process.argv[2]
const root = resolve(process.argv[3] ?? fileURLToPath(new URL("..", import.meta.url)))
const key = cacheKey(root)
const parent = cacheRoot(root)

if (mode !== "restore" && mode !== "store") {
  console.error("usage: opentui-types-cache.mjs restore|store [repo-root]")
  process.exit(2)
}
if (!key || !parent) {
  if (mode === "restore") console.log("opentui types: no cache for a modified or missing vendor/opentui; building")
  process.exit(mode === "restore" ? 1 : 0)
}

const dir = join(parent, key)
if (mode === "restore") {
  const hit = restore(root, dir)
  console.log(hit ? `opentui types: restored from cache (${key})` : `opentui types: no cache for ${key}; building`)
  process.exit(hit ? 0 : 1)
}
if (store(root, dir)) {
  prune(parent, KEEP)
  console.log(`opentui types: cached (${key})`)
}
