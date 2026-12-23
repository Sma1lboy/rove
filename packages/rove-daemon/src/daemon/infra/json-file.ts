import { randomUUID } from "node:crypto"
import { mkdirSync, renameSync, writeFileSync } from "node:fs"
import { mkdir, rename, writeFile } from "node:fs/promises"
import { dirname } from "node:path"

export interface WriteJsonAtomicOptions {
  mode?: number
  compact?: boolean
}

export async function writeTextAtomic(path: string, text: string, mode?: number): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const tmp = `${path}.tmp-${process.pid}-${randomUUID()}`
  await writeFile(tmp, text, { encoding: "utf8", mode })
  await rename(tmp, path)
}

export function writeTextAtomicSync(path: string, text: string, mode?: number): void {
  mkdirSync(dirname(path), { recursive: true })
  const tmp = `${path}.tmp-${process.pid}-${randomUUID()}`
  writeFileSync(tmp, text, { encoding: "utf8", mode })
  renameSync(tmp, path)
}

export async function writeJsonAtomic(
  path: string,
  body: unknown,
  { mode, compact = false }: WriteJsonAtomicOptions = {},
): Promise<void> {
  const text = compact ? JSON.stringify(body) : JSON.stringify(body, null, 2)
  await writeTextAtomic(path, `${text}\n`, mode)
}

const locks = new Map<string, Promise<unknown>>()

export function serialized<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const tail = locks.get(key) ?? Promise.resolve()
  const run = tail.then(fn)
  const settled = run.then(
    () => undefined,
    () => undefined,
  )
  locks.set(key, settled)
  void settled.then(() => {
    if (locks.get(key) === settled) locks.delete(key)
  })
  return run
}
