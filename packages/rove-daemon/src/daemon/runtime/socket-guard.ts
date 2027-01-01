import { randomBytes } from "node:crypto"
import { lstatSync } from "node:fs"
import { link, lstat, open, readFile, rename, stat, unlink, writeFile } from "node:fs/promises"
import { type Server, connect } from "node:net"
import { basename, dirname, join, resolve as resolvePath } from "node:path"
import { LockfileError, removeStaleLock } from "../infra/lockfile.ts"
import { OWNER_ONLY_FILE_MODE, tightenFilePermissions } from "../infra/owner-only.ts"
import { isWindowsPipePath } from "../infra/paths.ts"
import { isProcessAlive } from "../infra/process-alive.ts"

export const DEFAULT_SOCKET_WATCH_MS = 5000

const UNIX_SOCKET_MAX_BYTES = 103
const DEFAULT_PROBE_TIMEOUT_MS = 500
const TAKEOVER_LOCK_STALE_MS = 10_000
const TAKEOVER_LOCK_TIMEOUT_MS = 5_000
const TAKEOVER_LOCK_RETRY_MS = 15

const LINK_FALLBACK_CODES = new Set(["EEXIST", "EPERM", "EOPNOTSUPP", "EXDEV", "EINVAL"])

type EventedServer = Server & {
  once(event: "error", listener: (err: Error) => void): void
  removeListener(event: "error", listener: (err: Error) => void): void
}

interface OwnershipStamp {
  readonly dev: number
  readonly ino: number
}

export type UnixSocketProbeResult =
  | { readonly state: "absent" }
  | { readonly state: "stale"; readonly code: string }
  | { readonly state: "alive" }
  | { readonly state: "busy"; readonly reason: string; readonly code?: string }

const boundStamps = new WeakMap<Server, OwnershipStamp>()
const inProcessLocks = new Map<string, Promise<void>>()

function bindServer(server: Server, socketPath: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const evented = server as EventedServer
    evented.once("error", reject)
    server.listen(socketPath, () => {
      evented.removeListener("error", reject)
      resolve()
    })
  })
}

function closeServer(server: Server): Promise<void> {
  return new Promise<void>((resolve) => {
    try {
      server.close(() => resolve())
    } catch {
      resolve()
    }
  })
}

function tempSocketPathFor(socketPath: string): string {
  const dir = dirname(socketPath)
  const rand = randomBytes(4).toString("hex")
  const readable = join(dir, `.p-${process.pid}-${rand}.sock`)
  if (Buffer.byteLength(readable, "utf8") <= UNIX_SOCKET_MAX_BYTES) return readable
  const compact = join(dir, `.p${rand}`)
  if (Buffer.byteLength(compact, "utf8") <= UNIX_SOCKET_MAX_BYTES) return compact
  throw new Error(`unix socket directory path too long for atomic bind: ${dir}`)
}

function addressInUseError(socketPath: string, reason: string): NodeJS.ErrnoException {
  const err = new Error(`unix socket ${socketPath} is already in use: ${reason}`) as NodeJS.ErrnoException
  err.code = "EADDRINUSE"
  return err
}

async function withInProcessLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = inProcessLocks.get(key) ?? Promise.resolve()
  let release!: () => void
  const current = new Promise<void>((resolve) => {
    release = resolve
  })
  const tail = prev.then(() => current)
  inProcessLocks.set(key, tail)
  await prev
  try {
    return await fn()
  } finally {
    release()
    if (inProcessLocks.get(key) === tail) inProcessLocks.delete(key)
  }
}

async function createLockFile(lockPath: string, token: string): Promise<"acquired" | "exists"> {
  const sidecar = `${lockPath}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`
  await writeFile(sidecar, token, { encoding: "utf8", mode: OWNER_ONLY_FILE_MODE })
  try {
    await link(sidecar, lockPath)
    return "acquired"
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    if (code === "EEXIST") return "exists"
    if (code === "EPERM" || code === "EOPNOTSUPP" || code === "EXDEV") {
      try {
        const handle = await open(lockPath, "wx", OWNER_ONLY_FILE_MODE)
        try {
          await handle.writeFile(token, "utf8")
        } finally {
          await handle.close()
        }
        return "acquired"
      } catch (openErr) {
        if ((openErr as NodeJS.ErrnoException).code === "EEXIST") return "exists"
        throw openErr
      }
    }
    throw err
  } finally {
    await unlink(sidecar).catch(() => {})
  }
}

async function releaseTakeoverLock(lockPath: string, token: string): Promise<void> {
  try {
    const current = (await readFile(lockPath, "utf8")).trim()
    if (current !== token) return
    await unlink(lockPath)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err
  }
}

async function withSocketTakeoverLock<T>(socketPath: string, fn: () => Promise<T>): Promise<T> {
  const canonical = resolvePath(socketPath)
  return withInProcessLock(canonical, async () => {
    const lockPath = join(dirname(canonical), `.${basename(canonical)}.lock`)
    const token = `${process.pid}:${randomBytes(8).toString("hex")}`
    const deadline = Date.now() + TAKEOVER_LOCK_TIMEOUT_MS
    for (;;) {
      if ((await createLockFile(lockPath, token)) === "acquired") break
      let holder = ""
      let mtimeMs = Date.now()
      try {
        const [raw, st] = await Promise.all([readFile(lockPath, "utf8"), stat(lockPath)])
        holder = raw.trim()
        mtimeMs = st.mtimeMs
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") continue
        throw err
      }
      const holderPid = Number.parseInt(holder.split(":")[0] ?? "", 10)
      const deadHolder =
        Number.isInteger(holderPid) && holderPid > 1 && holderPid !== process.pid && !isProcessAlive(holderPid)
      const staleHolder = Date.now() - mtimeMs > TAKEOVER_LOCK_STALE_MS
      if (deadHolder || staleHolder) {
        try {
          removeStaleLock(lockPath, holder, 0)
        } catch (err) {
          if (!(err instanceof LockfileError)) await releaseTakeoverLock(lockPath, holder).catch(() => {})
        }
        continue
      }
      if (Date.now() >= deadline) {
        throw new Error(`timed out waiting for unix socket takeover lock at ${lockPath}`)
      }
      await new Promise((resolve) => setTimeout(resolve, TAKEOVER_LOCK_RETRY_MS))
    }
    try {
      return await fn()
    } finally {
      await releaseTakeoverLock(lockPath, token).catch(() => {})
    }
  })
}

export function socketFileExists(socketPath: string): boolean {
  if (isWindowsPipePath(socketPath)) return false
  try {
    lstatSync(socketPath)
    return true
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    return code !== "ENOENT" && code !== "ENOTDIR"
  }
}

async function unlinkLeftoverSocket(socketPath: string): Promise<void> {
  try {
    await unlink(socketPath)
  } catch (err) {
    const { code, message } = err as NodeJS.ErrnoException
    if (code === "ENOENT") return
    throw Object.assign(new Error(`could not remove the leftover socket file ${socketPath}: ${message}`), { code })
  }
}

export async function probeUnixSocket(
  socketPath: string,
  timeoutMs: number = DEFAULT_PROBE_TIMEOUT_MS,
): Promise<UnixSocketProbeResult> {
  const raw = await new Promise<
    | { readonly kind: "connect" }
    | { readonly kind: "timeout" }
    | { readonly kind: "error"; readonly code: string | undefined; readonly message: string }
  >((resolve) => {
    let settled = false
    const socket = connect(socketPath)
    const finish = (
      result:
        | { readonly kind: "connect" }
        | { readonly kind: "timeout" }
        | { readonly kind: "error"; readonly code: string | undefined; readonly message: string },
    ): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.destroy()
      resolve(result)
    }
    const timer = setTimeout(() => finish({ kind: "timeout" }), timeoutMs)
    timer.unref?.()
    socket.once("connect", () => finish({ kind: "connect" }))
    socket.once("error", (err) => {
      const code = (err as NodeJS.ErrnoException).code
      finish({ kind: "error", code, message: err.message })
    })
  })
  if (raw.kind === "connect") return { state: "alive" }
  if (raw.kind === "timeout") {
    return { state: "busy", reason: `probe timed out after ${timeoutMs}ms` }
  }
  if (raw.code === "ENOENT") {
    return process.platform === "win32" && socketFileExists(socketPath)
      ? { state: "stale", code: raw.code }
      : { state: "absent" }
  }
  if (raw.code === "ECONNREFUSED") return { state: "stale", code: raw.code }
  if (raw.code === "ENOTSOCK") {
    try {
      const st = await lstat(socketPath)
      if (st.isDirectory()) return { state: "busy", reason: "target path is a directory", code: raw.code }
      return { state: "stale", code: raw.code }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return { state: "absent" }
      return { state: "busy", reason: (err as Error).message, code: (err as NodeJS.ErrnoException).code }
    }
  }
  if (raw.code === "EPERM" || raw.code === "EACCES") {
    return { state: "busy", reason: `permission denied (${raw.code})`, code: raw.code }
  }
  return {
    state: "busy",
    reason: raw.message || raw.code || "connect failed",
    ...(raw.code ? { code: raw.code } : {}),
  }
}

export async function listenOnUnixSocket(
  server: Server,
  socketPath: string,
  options: { readonly replaceLive?: boolean } = {},
): Promise<void> {
  if (isWindowsPipePath(socketPath)) {
    await bindServer(server, socketPath)
    return
  }

  if (process.platform === "win32") {
    await withSocketTakeoverLock(socketPath, async () => {
      if (options.replaceLive) {
        await unlinkLeftoverSocket(socketPath)
      } else {
        const probe = await probeUnixSocket(socketPath)
        if (probe.state === "stale") {
          await unlinkLeftoverSocket(socketPath)
        } else if (probe.state === "alive" || probe.state === "busy") {
          const reason = probe.state === "alive" ? "active listener holds socket" : probe.reason
          throw addressInUseError(socketPath, reason)
        }
      }
      await bindServer(server, socketPath)
    })
    return
  }

  const tempPath = tempSocketPathFor(socketPath)
  await bindServer(server, tempPath)
  try {
    await tightenFilePermissions(tempPath)
    const st = await stat(tempPath)
    const stamp: OwnershipStamp = { dev: st.dev, ino: st.ino }
    await withSocketTakeoverLock(socketPath, async () => {
      if (options.replaceLive) {
        await rename(tempPath, socketPath)
        boundStamps.set(server, stamp)
        return
      }
      try {
        await link(tempPath, socketPath)
        await unlink(tempPath).catch(() => {})
        boundStamps.set(server, stamp)
        return
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code
        if (!code || !LINK_FALLBACK_CODES.has(code)) throw err
      }
      const probe = await probeUnixSocket(socketPath)
      if (probe.state === "absent" || probe.state === "stale") {
        await rename(tempPath, socketPath)
        boundStamps.set(server, stamp)
        return
      }
      const reason = probe.state === "alive" ? "active listener holds socket" : probe.reason
      throw addressInUseError(socketPath, reason)
    })
  } catch (err) {
    await closeServer(server)
    await unlink(tempPath).catch(() => {})
    throw err
  }
}

export async function readPidFile(pidPath: string): Promise<number | null> {
  try {
    const raw = await readFile(pidPath, "utf8")
    const pid = Number(raw.trim())
    return Number.isInteger(pid) && pid > 1 ? pid : null
  } catch {
    return null
  }
}

async function unlinkPidIfUnowned(pidPath: string, unrelatedPid: number | null = null): Promise<void> {
  const pid = await readPidFile(pidPath)
  if (pid !== null && pid !== unrelatedPid && pid !== process.pid && isProcessAlive(pid)) return
  await unlink(pidPath).catch(() => {})
}

export async function cleanupStaleSocket(
  socketPath: string,
  pidPath: string,
  unrelatedPid: number | null = null,
): Promise<void> {
  if (isWindowsPipePath(socketPath)) {
    await unlinkPidIfUnowned(pidPath, unrelatedPid)
    return
  }
  const run = async (): Promise<void> => {
    const survivor = await readPidFile(pidPath)
    if (survivor !== null && survivor !== unrelatedPid && survivor !== process.pid && isProcessAlive(survivor)) return
    const probe = await probeUnixSocket(socketPath)
    if (probe.state === "alive" || probe.state === "busy") return
    if (probe.state === "stale") await unlink(socketPath).catch(() => {})
    await unlink(pidPath).catch(() => {})
  }
  try {
    await withSocketTakeoverLock(socketPath, run)
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    if (code === "ENOENT" || code === "ENOTDIR") {
      await unlinkPidIfUnowned(pidPath, unrelatedPid)
      return
    }
    throw err
  }
}

export interface SocketOwnershipGuard {
  arm(server?: Server): Promise<void>
  release(server: Server): Promise<void>
}

async function readSocketStamp(socketPath: string): Promise<OwnershipStamp | null | "error"> {
  try {
    const s = await stat(socketPath)
    return { dev: s.dev, ino: s.ino }
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "ENOENT" ? null : "error"
  }
}

async function unlinkOwnedUnixSocket(
  socketPath: string,
  pidPath: string,
  ownedStamp: OwnershipStamp,
  boundByGuard: boolean,
): Promise<boolean> {
  try {
    let lost = false
    await withSocketTakeoverLock(socketPath, async () => {
      const now = await readSocketStamp(socketPath)
      if (now === "error") return
      if (now !== null && now.dev === ownedStamp.dev && now.ino === ownedStamp.ino) {
        await unlink(socketPath).catch(() => {})
        await unlinkPidIfUnowned(pidPath)
        return
      }
      if (now === null && !boundByGuard) {
        await unlinkPidIfUnowned(pidPath)
        return
      }
      lost = true
    })
    return lost
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    if (code === "ENOENT" || code === "ENOTDIR") return false
    throw err
  }
}

export function createSocketOwnershipGuard(options: {
  readonly socketPath: string
  readonly pidPath: string
  readonly watchMs?: number
  readonly onLost: () => void
}): SocketOwnershipGuard {
  const watchMs = options.watchMs ?? DEFAULT_SOCKET_WATCH_MS
  const pipeSocket = isWindowsPipePath(options.socketPath)
  let stamp: OwnershipStamp | null = null
  let armedPipe = false
  let lost = false
  let timer: ReturnType<typeof setInterval> | null = null
  let released: Promise<void> | undefined

  const stopTimer = (): void => {
    if (timer) clearInterval(timer)
    timer = null
  }
  const verify = async (): Promise<void> => {
    if (stamp === null || lost) return
    const now = await readSocketStamp(options.socketPath)
    if (now === "error") return
    if (now === null || now.dev !== stamp.dev || now.ino !== stamp.ino) lost = true
  }
  const check = async (): Promise<void> => {
    if (stamp === null || lost) return
    await verify()
    if (!lost) return
    stopTimer()
    options.onLost()
  }
  const doRelease = async (server: Server): Promise<void> => {
    stopTimer()
    if (pipeSocket) {
      if (!armedPipe) {
        server.unref()
        return
      }
      await closeServer(server)
      await unlinkPidIfUnowned(options.pidPath)
      return
    }
    await verify()
    if (stamp === null || lost) {
      server.unref()
      return
    }
    const ownedStamp = stamp
    const boundByGuard = boundStamps.has(server)
    await closeServer(server)
    if (await unlinkOwnedUnixSocket(options.socketPath, options.pidPath, ownedStamp, boundByGuard)) lost = true
  }

  return {
    async arm(server?: Server) {
      if (pipeSocket) {
        armedPipe = true
        return
      }
      const bound = server ? boundStamps.get(server) : undefined
      if (bound) {
        stamp = bound
      } else {
        const now = await readSocketStamp(options.socketPath)
        if (now === null || now === "error") return
        stamp = now
      }
      if (watchMs > 0) {
        if (bound) {
          await check()
          if (lost) return
        }
        timer = setInterval(() => void check(), watchMs)
        timer.unref?.()
      }
    },
    release(server: Server) {
      released ??= doRelease(server)
      return released
    },
  }
}
