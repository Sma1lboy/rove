import { createHash, randomBytes } from "node:crypto"
import { linkSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs"
import { link, mkdir, readFile, unlink, writeFile } from "node:fs/promises"
import { dirname } from "node:path"
import { isProcessAlive } from "./process-alive.ts"

export interface LockfileOptions {
  readonly forceTakeover?: boolean
}

export { isProcessAlive }

export class LockfileError extends Error {
  readonly heldByPid: number
  constructor(message: string, heldByPid: number) {
    super(message)
    this.name = "LockfileError"
    this.heldByPid = heldByPid
  }
}

export async function acquire(lockPath: string, opts: LockfileOptions = {}): Promise<string> {
  await mkdir(dirname(lockPath), { recursive: true })
  const token = `${process.pid}:${randomBytes(8).toString("hex")}`
  const sidecar = `${lockPath}.${token.replace(":", "-")}`

  for (;;) {
    await writeFile(sidecar, token)
    try {
      await link(sidecar, lockPath)
      return token
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err
    } finally {
      await unlink(sidecar).catch(() => {})
    }

    let holder: string
    try {
      holder = (await readFile(lockPath, "utf8")).trim()
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err
      continue
    }

    const holderPid = Number.parseInt(holder, 10)
    const alive = Number.isFinite(holderPid) && holderPid > 0 && isProcessAlive(holderPid)
    if (alive && !opts.forceTakeover) {
      throw new LockfileError(`task index is locked by another Rove instance (pid ${holderPid})`, holderPid)
    }

    console.warn(
      `[rove] removing stale lockfile at ${lockPath} (was held by pid ${holderPid}` +
        `${alive ? ", forced" : ", process gone"})`,
    )
    removeStaleLock(lockPath, holder)
  }
}

export async function release(lockPath: string, token: string): Promise<void> {
  let current: string
  try {
    current = (await readFile(lockPath, "utf8")).trim()
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return
    throw err
  }
  if (current !== token) return
  try {
    await unlink(lockPath)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return
    throw err
  }
}

export const retryDelayMs = (): number => 1 + Math.random() * 4

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

export function acquireSync(lockPath: string, timeoutMs = 5_000): string {
  mkdirSync(dirname(lockPath), { recursive: true })
  const token = `${process.pid}:${randomBytes(8).toString("hex")}`
  const sidecar = `${lockPath}.${token.replace(":", "-")}`
  const deadline = Date.now() + timeoutMs

  for (;;) {
    writeFileSync(sidecar, token)
    try {
      linkSync(sidecar, lockPath)
      return token
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err
    } finally {
      try {
        unlinkSync(sidecar)
      } catch {}
    }

    let holder: string
    try {
      holder = readFileSync(lockPath, "utf8").trim()
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err
      continue
    }

    const holderPid = Number.parseInt(holder, 10)
    if (Number.isFinite(holderPid) && holderPid > 0 && isProcessAlive(holderPid)) {
      if (Date.now() >= deadline) {
        throw new LockfileError(`${lockPath} is locked by another Rove instance (pid ${holderPid})`, holderPid)
      }
      sleepSync(retryDelayMs())
      continue
    }
    console.warn(`[rove] removing stale lockfile at ${lockPath} (was held by pid ${holderPid}, process gone)`)
    removeStaleLock(lockPath, holder, timeoutMs)
  }
}

export function releaseSync(lockPath: string, token: string): void {
  try {
    if (readFileSync(lockPath, "utf8").trim() !== token) return
    unlinkSync(lockPath)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err
  }
}

export function removeStaleLock(lockPath: string, holder: string, timeoutMs?: number): void {
  const claim = `${lockPath}.stale-${createHash("sha1").update(holder).digest("hex").slice(0, 16)}`
  const token = acquireSync(claim, timeoutMs)
  try {
    releaseSync(lockPath, holder)
  } finally {
    releaseSync(claim, token)
  }
}

export function withLockSync<T>(lockPath: string, run: () => T): T {
  const token = acquireSync(lockPath)
  try {
    return run()
  } finally {
    releaseSync(lockPath, token)
  }
}
