#!/usr/bin/env bun

import { spawnSync } from "node:child_process"
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { posix } from "node:path"

const ROOT = "test/render"

function testFiles(dir) {
  const found = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = posix.join(dir, entry.name)
    if (entry.isDirectory()) found.push(...testFiles(path))
    else if (/\.test\.tsx?$/.test(entry.name)) found.push(path)
  }
  return found
}

const all = testFiles(ROOT).sort()

function parseShard(argv) {
  const raw = argv.find((a) => a.startsWith("--shard="))?.slice("--shard=".length)
  if (!raw) return null
  const m = /^(\d+)\/(\d+)$/.exec(raw)
  if (!m) {
    console.error(`render-track: --shard wants i/n, got ${JSON.stringify(raw)}`)
    process.exit(2)
  }
  const index = Number(m[1])
  const total = Number(m[2])
  if (index < 1 || total < 1 || index > total) {
    console.error(`render-track: --shard ${index}/${total} is out of range`)
    process.exit(2)
  }
  return { index, total }
}
const shard = parseShard(process.argv.slice(2))
const halfArg = process.argv
  .slice(2)
  .find((a) => a.startsWith("--half="))
  ?.slice("--half=".length)
if (halfArg && halfArg !== "main" && halfArg !== "pty") {
  console.error(`render-track: --half wants main or pty, got ${JSON.stringify(halfArg)}`)
  process.exit(2)
}
const runMain = halfArg !== "pty"
const runPty = halfArg !== "main"

const platformArg = process.argv
  .slice(2)
  .find((a) => a.startsWith("--platform="))
  ?.slice("--platform=".length)
if (platformArg && platformArg !== "linux" && platformArg !== "macos") {
  console.error(`render-track: --platform wants linux or macos, got ${JSON.stringify(platformArg)}`)
  process.exit(2)
}
const ratchet = new Set(
  readFileSync(posix.join("test", "render-linux-known-failing.txt"), "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#")),
)
const isPty = (path) => /(^|\/)pty-[^/]*\.test\.tsx?$/.test(path)
const pty = all.filter(isPty)
const mainAllUnfiltered = all.filter((path) => !isPty(path))
const mainAll =
  platformArg === "linux"
    ? mainAllUnfiltered.filter((path) => !ratchet.has(path))
    : platformArg === "macos"
      ? mainAllUnfiltered.filter((path) => ratchet.has(path))
      : mainAllUnfiltered
for (const entry of ratchet) {
  if (!mainAllUnfiltered.includes(entry)) {
    console.error(`render-track: ratchet lists ${entry}, which is not a render test file`)
    process.exit(2)
  }
}
const main = shard ? mainAll.filter((_, i) => i % shard.total === shard.index - 1) : mainAll

if (pty.length === 0 || mainAll.length === 0) {
  console.error(`render-track: expected both halves to be non-empty (main=${mainAll.length}, pty=${pty.length})`)
  process.exit(2)
}
if (shard && main.length === 0) {
  console.error(`render-track: shard ${shard.index}/${shard.total} selected 0 of ${mainAll.length} files`)
  process.exit(2)
}

const PTY_TIMEOUT_MS = 3 * 60_000

const diskFreeTmpEnv =
  process.platform === "linux" && existsSync("/dev/shm") ? { ...process.env, TMPDIR: "/dev/shm" } : process.env

function run(label, files, timeoutMs) {
  console.log(`\n=== render track: ${label} (${files.length} files) ===\n`)
  const result = spawnSync("bun", ["test", ...files], {
    stdio: "inherit",
    env: diskFreeTmpEnv,
    timeout: timeoutMs,
    killSignal: "SIGKILL",
  })
  if (result.error?.code === "ETIMEDOUT") {
    console.error(
      `
render track: the ${label} half produced no result within ${Math.round(timeoutMs / 1000)}s and was killed.
This is the wedge in oven-sh/bun#42171, not a slow runner: a PTY child and the
bun runtime deadlock in a synchronous wait4(), so the process sits at 0% CPU
forever. Whatever the other half reported above still stands.
`,
    )
    return false
  }
  return result.status === 0 && !result.signal
}

const label = shard ? `main ${shard.index}/${shard.total}` : "main"
const mainOk = runMain ? run(label, main, undefined) : true
const ptyOk = runPty && (!shard || shard.index === 1) ? run("pty", pty, PTY_TIMEOUT_MS) : true

if (!mainOk || !ptyOk) {
  console.error(`\nrender track failed (main=${mainOk ? "pass" : "FAIL"}, pty=${ptyOk ? "pass" : "FAIL"})`)
  process.exit(1)
}
