import { createHash, randomBytes } from "node:crypto"
import { mkdirSync, realpathSync, renameSync, unlinkSync, writeFileSync } from "node:fs"
import { mkdir, rename, unlink, writeFile } from "node:fs/promises"
import { basename, dirname, join } from "node:path"
import { roveStateDir } from "@sma1lboy/rove-core/env.ts"
import { acquireSync, acquireWithRetry, release, releaseSync } from "@sma1lboy/rove-core/orchestrator/index/lockfile.ts"
import { isMissing, realFile } from "@sma1lboy/rove-daemon/daemon/infra/real-file.ts"
import { readTextFileIfRegular, readTextFileIfRegularSync } from "../history/file-bounds.ts"

export const MAX_SHARED_CONFIG_BYTES = 8 * 1024 * 1024

function realFolder(folder: string): string {
  try {
    return realpathSync(folder)
  } catch (err) {
    if (!isMissing(err) || dirname(folder) === folder) throw err
    return join(realFolder(dirname(folder)), basename(folder))
  }
}

function linkedFile(file: string): string {
  try {
    return realFile(file).path
  } catch (err) {
    if (!isMissing(err)) throw err
    return join(realFolder(dirname(file)), basename(file))
  }
}

function stagingPath(file: string): string {
  return `${file}.rove-${process.pid}-${randomBytes(6).toString("hex")}.tmp`
}

function sharedConfigLockPath(file: string): string {
  return join(roveStateDir(), `shared-config-${createHash("sha256").update(file).digest("hex").slice(0, 16)}.lock`)
}

const MAX_ATTEMPTS = 5

export type LoadSharedDoc = (raw: string | undefined) => Record<string, unknown> | undefined

export type BuildSharedDoc = (doc: Record<string, unknown>) => string | undefined

export function readSharedConfigSync(file: string): string | undefined {
  try {
    const raw = readTextFileIfRegularSync(file, MAX_SHARED_CONFIG_BYTES)
    if (raw === null) throw new Error(`Refusing non-regular or oversized config: ${file}`)
    return raw
  } catch (err) {
    if (err instanceof Error && "code" in err && err.code === "ENOENT") return undefined
    throw err
  }
}

async function readRaw(file: string): Promise<string | undefined> {
  try {
    const raw = await readTextFileIfRegular(file, MAX_SHARED_CONFIG_BYTES)
    if (raw === null) throw new Error(`Refusing non-regular or oversized config: ${file}`)
    return raw
  } catch (err) {
    if (err instanceof Error && "code" in err && err.code === "ENOENT") return undefined
    throw err
  }
}

export function updateSharedJsonSync(path: string, load: LoadSharedDoc, build: BuildSharedDoc): void {
  const file = linkedFile(path)
  const lockPath = sharedConfigLockPath(file)
  const lockToken = acquireSync(lockPath)
  try {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const before = readSharedConfigSync(file)
      const doc = load(before)
      if (!doc) return
      const text = build(doc)
      if (text === undefined) return
      const tmp = stagingPath(file)
      try {
        mkdirSync(dirname(file), { recursive: true })
        writeFileSync(tmp, text, { mode: 0o600, flag: "wx" })
        if (readSharedConfigSync(file) === before) {
          renameSync(tmp, file)
          return
        }
      } finally {
        try {
          unlinkSync(tmp)
        } catch {}
      }
    }
    throw new Error(`gave up updating ${file} after ${MAX_ATTEMPTS} concurrent writes`)
  } finally {
    releaseSync(lockPath, lockToken)
  }
}

export async function updateSharedJson(path: string, load: LoadSharedDoc, build: BuildSharedDoc): Promise<void> {
  const file = linkedFile(path)
  const lockPath = sharedConfigLockPath(file)
  const lockToken = await acquireWithRetry(lockPath)
  try {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const before = await readRaw(file)
      const doc = load(before)
      if (!doc) return
      const text = build(doc)
      if (text === undefined) return
      const tmp = stagingPath(file)
      try {
        await mkdir(dirname(file), { recursive: true })
        await writeFile(tmp, text, { mode: 0o600, flag: "wx" })
        if ((await readRaw(file)) === before) {
          await rename(tmp, file)
          return
        }
      } finally {
        await unlink(tmp).catch(() => {})
      }
    }
    throw new Error(`gave up updating ${file} after ${MAX_ATTEMPTS} concurrent writes`)
  } finally {
    await release(lockPath, lockToken)
  }
}
