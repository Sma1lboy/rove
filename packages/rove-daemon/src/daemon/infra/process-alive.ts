import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"

function isZombie(pid: number): boolean {
  try {
    if (process.platform === "linux") {
      const procStat = readFileSync(`/proc/${pid}/stat`, "utf8")
      return procStat.slice(procStat.lastIndexOf(")") + 2).startsWith("Z")
    }
    if (process.platform === "win32") return false
    return spawnSync("ps", ["-o", "stat=", "-p", String(pid)], { encoding: "utf8" }).stdout.startsWith("Z")
  } catch {
    return false
  }
}

export function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
  } catch (err) {
    return (err as NodeJS.ErrnoException).code !== "ESRCH"
  }
  return !isZombie(pid)
}
