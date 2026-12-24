import { randomUUID } from "node:crypto"
import { type FileHandle, mkdir, open, readdir, rm, stat, statfs } from "node:fs/promises"
import { join } from "node:path"
import { roveStateDir } from "@sma1lboy/rove-core/env.ts"
import { localVersion } from "@sma1lboy/rove-core/worktree/file-on.ts"

const OPENED_MS = 2_000
const LEFTOVER_MS = 60 * 60 * 1000
const SPARE_BYTES = 512 * 1024 * 1024
const KEEPS_BUN_FROM_APPLYING_RANGE = new Uint8Array(1)

export const heldDir = () => join(roveStateDir(), "sending")
const drop = (path: string) => rm(path, { force: true }).catch(() => {})

async function dropLeftovers(dir: string): Promise<void> {
  for (const name of await readdir(dir)) {
    const found = await stat(join(dir, name)).catch(() => null)
    if (found && Date.now() - found.mtimeMs > LEFTOVER_MS) await drop(join(dir, name))
  }
}

export async function openedFile(file: FileHandle, version: string): Promise<Blob> {
  const stat = await file.stat()
  if (!stat.isFile() || localVersion(stat) !== version) {
    await file.close()
    throw new Error("the file changed while it was read")
  }
  setTimeout(() => void file.close(), OPENED_MS)
  return Bun.file(`/dev/fd/${file.fd}`)
}

export async function heldFile(parts: AsyncIterable<Uint8Array>, size: number, signal: AbortSignal): Promise<Blob> {
  const dir = heldDir()
  await mkdir(dir, { recursive: true, mode: 0o700 })
  await dropLeftovers(dir)
  const disk = await statfs(dir)
  if (disk.bavail * disk.bsize < size + SPARE_BYTES) throw new Error("not enough room on the disk to send this file")
  const path = join(dir, randomUUID())
  const file = await open(path, "wx", 0o600)
  try {
    await file.appendFile(KEEPS_BUN_FROM_APPLYING_RANGE)
    for await (const part of parts) {
      signal.throwIfAborted()
      await file.appendFile(part)
    }
    await file.close()
  } catch (err) {
    await file.close().catch(() => {})
    await drop(path)
    throw err
  }
  setTimeout(() => void drop(path), OPENED_MS)
  return Bun.file(path).slice(KEEPS_BUN_FROM_APPLYING_RANGE.length, KEEPS_BUN_FROM_APPLYING_RANGE.length + size)
}
