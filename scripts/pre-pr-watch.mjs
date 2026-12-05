import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, watch, writeFileSync } from "node:fs"
import { loadavg } from "node:os"
import { join } from "node:path"
import { buildTreeIndex } from "./pre-pr-cache.mjs"

export const PID_FILE = ".scratch/pre-pr-watch.pid"
const LOCK = "/tmp/rove-heavy.lock"
const IGNORED = /(^|\/)(\.git|node_modules|\.scratch|dist|coverage|\.build|\.turbo)(\/|$)/

export const ignored = (rel) => IGNORED.test(rel.split("\\").join("/"))

export function watcherPid(root) {
  try {
    const pid = Number(readFileSync(join(root, PID_FILE), "utf8"))
    process.kill(pid, 0)
    return pid
  } catch {
    return null
  }
}

function lockedCommand(cmd, args) {
  if (process.platform === "darwin") return ["lockf", [LOCK, cmd, ...args]]
  if (process.platform === "linux") return ["flock", [LOCK, cmd, ...args]]
  return [cmd, args]
}

const treeHash = (root) => createHash("sha256").update(JSON.stringify(buildTreeIndex(root))).digest("hex")

export function watchPrePr(root, { debounceMs = 2000, maxLoad = 14, prePr = join(root, "scripts", "pre-pr.mjs") } = {}) {
  mkdirSync(join(root, ".scratch"), { recursive: true })
  const pidFile = join(root, PID_FILE)
  const logFile = join(root, ".scratch", "pre-pr-watch.log")
  writeFileSync(pidFile, String(process.pid))
  const parent = process.ppid
  let child = null
  let timer = null
  let lastTree = null
  let pending = true

  const stop = () => {
    child?.kill("SIGTERM")
    rmSync(pidFile, { force: true })
    process.exit(0)
  }
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, stop)
  setInterval(() => process.ppid !== parent && stop(), 5000)

  const schedule = (ms) => {
    clearTimeout(timer)
    timer = setTimeout(tick, ms)
  }
  watch(root, { recursive: true }, (_event, rel) => {
    if (!rel || ignored(String(rel))) return
    pending = true
    schedule(debounceMs)
  })

  function tick() {
    if (child || !pending) return
    if (loadavg()[0] > maxLoad) return schedule(10_000)
    pending = false
    const tree = treeHash(root)
    if (tree === lastTree) return
    lastTree = tree
    const start = Date.now()
    const log = openSync(logFile, "w")
    const [cmd, args] = lockedCommand(process.execPath, [prePr, "--no-fetch", "--jobs", "2"])
    child = spawn(cmd, args, { cwd: root, stdio: ["ignore", log, log] })
    child.on("close", (code) => {
      closeSync(log)
      child = null
      const secs = ((Date.now() - start) / 1000).toFixed(1)
      const failed = [...readFileSync(logFile, "utf8").matchAll(/^✗ (.+?) \(/gm)].map((m) => m[1])
      const verdict = code === 0 ? "all green" : `red: ${failed.join(", ") || `exit ${code}`}`
      console.log(`watch: checked the current tree in ${secs}s, ${verdict} (log: ${logFile})`)
      if (pending) schedule(debounceMs)
    })
  }

  console.log(`watch: pre-pr checks rerun ${debounceMs / 1000}s after the last edit; Ctrl-C or closing this terminal stops it`)
  tick()
}

export function cacheSummary(root, results, cacheable, { same }) {
  const mine = results.filter((r) => cacheable.has(r.name))
  const ran = mine.filter((r) => !r.cached).length
  const pid = watcherPid(root)
  const line =
    ran === 0
      ? `cache: all ${mine.length} cacheable checks matched the current tree by content hash${pid ? ` (watcher pid ${pid})` : ""}`
      : `cache: ${ran} of ${mine.length} cacheable checks had no result for the current tree and ran here${pid ? ` (watcher pid ${pid} had not caught up)` : ""}`
  return same ? line : `${line}; files changed during the run, so its results were not cached`
}
