import { execFileSync, spawnSync } from "node:child_process"
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

const WINDOWS = process.platform === "win32"
const RUNTIME = WINDOWS ? "bun.exe" : "bun"
const ENTRY = ["pkg", "node_modules", "@sma1lboy", "rove", "dist", "cli", "rove-run.js"]

export function compareVersions(a: string, b: string): number {
  const parse = (v: string) => {
    const [core = "", pre] = v.trim().split("-", 2)
    return { nums: core.split(".").map(Number), pre }
  }
  const x = parse(a)
  const y = parse(b)
  for (let i = 0; i < 3; i++) {
    const d = (x.nums[i] ?? 0) - (y.nums[i] ?? 0)
    if (d !== 0) return d
  }
  if (x.pre === y.pre) return 0
  if (x.pre === undefined) return 1
  if (y.pre === undefined) return -1
  return x.pre.localeCompare(y.pre, undefined, { numeric: true })
}

export type Verdict = "lead" | "follow" | "leave"

export function verdict(mine: string, daemon: string | null, daemonCoreOnDisk: boolean): Verdict {
  if (daemon === null) return "leave"
  if (!daemonCoreOnDisk) return "lead"
  const order = compareVersions(mine, daemon)
  return order > 0 ? "lead" : order < 0 ? "follow" : "leave"
}

export interface Carried {
  readonly version: string
  readonly shim: string
}

function writeAtomic(path: string, text: string, mode?: number): void {
  const staging = `${path}.${process.pid}`
  writeFileSync(staging, text, mode === undefined ? "utf8" : { encoding: "utf8", mode })
  if (mode !== undefined) chmodSync(staging, mode)
  renameSync(staging, path)
}

export function installCarriedCore(resources: string, home: string = homedir()): Carried | null {
  const src = join(resources, "core")
  if (!existsSync(join(src, "version"))) return null
  const version = readFileSync(join(src, "version"), "utf8").trim()
  const store = join(home, ".rove", "core")
  const dest = join(store, version)
  if (!existsSync(join(dest, ".ready"))) {
    mkdirSync(store, { recursive: true })
    const staging = `${dest}.staging.${process.pid}`
    rmSync(staging, { recursive: true, force: true })
    cpSync(src, staging, { recursive: true })
    // cpSync carries com.apple.quarantine over from a downloaded bundle; a quarantined runtime would be stopped by Gatekeeper
    if (process.platform === "darwin") spawnSync("/usr/bin/xattr", ["-dr", "com.apple.quarantine", staging])
    writeFileSync(join(staging, ".ready"), "")
    try {
      renameSync(staging, dest)
    } catch {
      rmSync(staging, { recursive: true, force: true })
    }
  }
  const currentFile = join(store, "current")
  const current = existsSync(currentFile) ? readFileSync(currentFile, "utf8").trim() : ""
  if (!current || !existsSync(join(store, current, ".ready")) || compareVersions(version, current) > 0) {
    writeAtomic(currentFile, `${version}\n`)
  }
  const shim = join(store, WINDOWS ? "rove.cmd" : "rove")
  if (WINDOWS) {
    writeAtomic(
      shim,
      `@echo off\r\nset /p ROVE_CORE_V=<"%~dp0current"\r\n"%~dp0%ROVE_CORE_V%\\${RUNTIME}" "%~dp0%ROVE_CORE_V%\\${ENTRY.join("\\")}" %*\r\n`,
    )
  } else {
    writeAtomic(
      shim,
      `#!/bin/sh\nd='${store}'\nIFS= read -r v < "$d/current" || exit 127\nexec "$d/$v/${RUNTIME}" "$d/$v/${ENTRY.join("/")}" "$@"\n`,
      0o755,
    )
  }
  return { version: readFileSync(currentFile, "utf8").trim(), shim }
}

interface DaemonFacts {
  readonly version: string
  readonly invocation: readonly string[]
}

function runningDaemon(shim: string): DaemonFacts | null {
  const status = spawnSync(WINDOWS ? `"${shim}"` : shim, ["daemon", "status", "--json"], {
    encoding: "utf8",
    timeout: 15_000,
    shell: WINDOWS,
  })
  if (status.status !== 0) return null
  try {
    const facts = JSON.parse(status.stdout) as { roveVersion?: string; daemonPid?: number }
    if (!facts.roveVersion || !facts.daemonPid) return null
    // ponytail: reads argv from ps and splits on spaces; the daemon should report its own invocation in daemon.status
    if (WINDOWS) return { version: facts.roveVersion, invocation: [] }
    const command = execFileSync("/bin/ps", ["-ww", "-o", "command=", "-p", String(facts.daemonPid)], {
      encoding: "utf8",
    })
    return { version: facts.roveVersion, invocation: command.trim().split(" ").slice(0, 2) }
  } catch {
    return null
  }
}

export function chooseCore(carried: Carried, followFile: string, log: (message: string) => void): string {
  const daemon = runningDaemon(carried.shim)
  const onDisk = daemon?.invocation.every((part) => existsSync(part)) ?? false
  const what = verdict(carried.version, daemon?.version ?? null, onDisk)
  log(
    `core: mine ${carried.version}, daemon ${daemon?.version ?? "none"}${daemon && !onDisk ? " (gone from disk)" : ""}: ${what}`,
  )
  if (what === "lead") {
    const restart = spawnSync(WINDOWS ? `"${carried.shim}"` : carried.shim, ["daemon", "restart"], {
      encoding: "utf8",
      timeout: 60_000,
      shell: WINDOWS,
    })
    log(`core: daemon restart exit ${restart.status} ${restart.stderr.trim().split("\n").pop() ?? ""}`)
  }
  if (what === "follow" && daemon && !WINDOWS) {
    writeAtomic(followFile, `#!/bin/sh\nexec ${daemon.invocation.map((part) => `'${part}'`).join(" ")} "$@"\n`, 0o755)
    return followFile
  }
  return carried.shim
}

if (process.argv[1]?.endsWith("core.ts")) {
  const eq = (got: unknown, want: unknown) => {
    if (got !== want) throw new Error(`got ${String(got)}, want ${String(want)}`)
  }
  eq(Math.sign(compareVersions("0.9.401", "0.9.400")), 1)
  eq(Math.sign(compareVersions("0.9.357-next.2380", "0.9.357")), -1)
  eq(Math.sign(compareVersions("0.9.357-next.2380", "0.9.356")), 1)
  eq(Math.sign(compareVersions("0.9.357-next.10", "0.9.357-next.9")), 1)
  eq(compareVersions("0.9.400", "0.9.400"), 0)
  eq(verdict("0.9.400", null, false), "leave")
  eq(verdict("0.9.400", "0.9.340", true), "lead")
  eq(verdict("0.9.400", "0.9.401", true), "follow")
  eq(verdict("0.9.400", "0.9.401", false), "lead")
  eq(verdict("0.9.400", "0.9.400", true), "leave")
  console.log("core.ts ok")
}
