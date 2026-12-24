import { existsSync } from "node:fs"
import { readFile, readdir } from "node:fs/promises"
import { type PsSnapshot, psSnapshot } from "@sma1lboy/rove-core/engine/session/foreground.ts"
import { type ProcRow, serializeProcRows } from "@sma1lboy/rove-core/engine/session/process-rows.ts"

const procChildrenSupported =
  process.platform === "linux" && existsSync(`/proc/${process.pid}/task/${process.pid}/children`)

function gone(err: unknown): boolean {
  const code = (err as NodeJS.ErrnoException | null)?.code
  return code === "ENOENT" || code === "ESRCH"
}

async function childPids(pid: number): Promise<number[]> {
  let tids: string[]
  try {
    tids = await readdir(`/proc/${pid}/task`)
  } catch (err) {
    if (gone(err)) return []
    throw err
  }
  const lists = await Promise.all(
    tids.map((tid) =>
      readFile(`/proc/${pid}/task/${tid}/children`, "utf8").catch((err) => {
        if (gone(err)) return ""
        throw err
      }),
    ),
  )
  return lists.flatMap((text) => text.split(" ").filter(Boolean).map(Number))
}

async function argsOf(pid: number): Promise<string | null> {
  try {
    const argv = (await readFile(`/proc/${pid}/cmdline`, "utf8")).split("\0").filter(Boolean)
    if (argv.length > 0) return argv.join(" ")
    return `[${(await readFile(`/proc/${pid}/comm`, "utf8")).trim()}]`
  } catch (err) {
    if (gone(err)) return null
    throw err
  }
}

export async function procDescendantRows(anchors: readonly number[]): Promise<ProcRow[]> {
  const rows: ProcRow[] = []
  const visited = new Set<number>(anchors)
  let frontier = [...visited]
  while (frontier.length > 0) {
    const level = await Promise.all(frontier.map(async (ppid) => (await childPids(ppid)).map((pid) => ({ pid, ppid }))))
    frontier = []
    for (const { pid, ppid } of level.flat()) {
      if (visited.has(pid)) continue
      visited.add(pid)
      const args = await argsOf(pid)
      if (args === null) continue
      rows.push({ pid, ppid, args })
      frontier.push(pid)
    }
  }
  return rows
}

export const descendantSnapshot: PsSnapshot = async (anchors) => {
  if (!procChildrenSupported || !anchors || anchors.length === 0) return psSnapshot(anchors)
  try {
    return serializeProcRows(await procDescendantRows(anchors))
  } catch {
    return psSnapshot(anchors)
  }
}
