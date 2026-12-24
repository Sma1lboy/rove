import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { type Home, stopHome } from "../tour/seed.ts"

const pidsOf = (home: Home): number[] =>
  readdirSync(home.home, { recursive: true, encoding: "utf8" })
    .filter((path) => path.endsWith(".pid"))
    .map((path) => Number.parseInt(readFileSync(join(home.home, path), "utf8"), 10))
    .filter((pid) => pid > 1)

const alive = (pid: number): boolean => {
  try {
    return process.kill(pid, 0)
  } catch {
    return false
  }
}

export async function stopRecorded(home: Home): Promise<boolean> {
  const pids = pidsOf(home)
  stopHome(home)
  for (let i = 0; i < 50 && pids.some(alive); i++) await Bun.sleep(100)
  const clean = pids.length > 0 && !pids.some(alive)
  console.log(`info stopped ${pids.join(", ")}${clean ? "" : `, still there: ${pids.filter(alive).join(", ")}`}`)
  return clean
}
