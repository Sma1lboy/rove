import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"

const PARENT = "/private/tmp"
const PREFIX = "rmg-"
const mine = new Set<string>()

export const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function processesOf(root: string): number[] {
  const { stdout } = spawnSync("ps", ["-Aww", "-E", "-o", "pid=,command="], { encoding: "utf8", maxBuffer: 1 << 28 })
  return stdout
    .split("\n")
    .filter((line) => line.includes(`${root.replace(/^\/private/, "")}/`))
    .map((line) => Number.parseInt(line))
    .filter((pid) => pid && pid !== process.pid)
}

export function clear(root: string): number {
  const found = processesOf(root)
  for (const pid of found) if (alive(pid)) process.kill(pid, "SIGKILL")
  rmSync(root, { recursive: true, force: true })
  mine.delete(root)
  return found.length
}

export function newRoot(name: string): string {
  const root = mkdtempSync(`${PARENT}/${PREFIX}${process.pid}-${name}-`)
  writeFileSync(`${root}/owner`, String(process.pid))
  mine.add(root)
  return root
}

function readOwner(root: string): number {
  try {
    return Number(readFileSync(`${root}/owner`, "utf8"))
  } catch {
    return process.pid
  }
}

export function clearAbandoned() {
  for (const name of readdirSync(PARENT).filter((name) => name.startsWith(PREFIX))) {
    const root = `${PARENT}/${name}`
    const owner = Number(/^rmg-(\d+)-/.exec(name)?.[1] ?? readOwner(root))
    if (!alive(owner)) clear(root)
  }
}

process.on("exit", () => {
  for (const root of [...mine]) clear(root)
})
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => process.exit(1))
