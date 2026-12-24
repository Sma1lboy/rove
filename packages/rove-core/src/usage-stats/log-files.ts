import { constants, type Dirent, type Stats } from "node:fs"
import { open, readdir, stat } from "node:fs/promises"
import { join } from "node:path"

const MAX_DEPTH = 6
const SLICE_MS = 12
const STAT_CONCURRENCY = 8

export async function walk(
  root: string,
  since: number,
  depth: number,
  out: { path: string; st: Stats }[],
  tick: () => Promise<void>,
) {
  let entries: Dirent[]
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch {
    return
  }
  await tick()
  const dirs: string[] = []
  const files: string[] = []
  for (const entry of entries) {
    const path = join(root, entry.name)
    if (entry.isDirectory()) {
      if (depth < MAX_DEPTH) dirs.push(path)
    } else if (entry.isFile() && entry.name.endsWith(".jsonl")) files.push(path)
  }
  for (let i = 0; i < files.length; i += STAT_CONCURRENCY) {
    const slice = files.slice(i, i + STAT_CONCURRENCY)
    const stats = await Promise.all(slice.map((p) => stat(p).catch(() => null)))
    for (let j = 0; j < slice.length; j++) {
      const st = stats[j]
      if (st && st.mtimeMs >= since) out.push({ path: slice[j] as string, st })
    }
  }
  for (const dir of dirs) await walk(dir, since, depth + 1, out, tick)
}

export function yielder(): () => Promise<void> {
  let slice = Date.now()
  return async () => {
    if (Date.now() - slice < SLICE_MS) return
    await new Promise<void>((r) => setImmediate(r))
    slice = Date.now()
  }
}

export async function readSlice(path: string, from: number, length: number): Promise<Buffer> {
  const handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK)
  try {
    const buf = Buffer.alloc(length)
    return buf.subarray(0, (await handle.read(buf, 0, length, from)).bytesRead)
  } finally {
    await handle.close()
  }
}
