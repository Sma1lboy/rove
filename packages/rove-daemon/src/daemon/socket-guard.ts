import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { readFile, stat, unlink } from "node:fs/promises"
import type { Server } from "node:net"
import { tightenFilePermissions } from "./owner-only.ts"
import { isWindowsPipePath } from "./paths.ts"

export const DEFAULT_SOCKET_WATCH_MS = 5000

type EventedServer = Server & {
  once(event: "error", listener: (err: Error) => void): void
  removeListener(event: "error", listener: (err: Error) => void): void
}

export async function listenOnUnixSocket(server: Server, socketPath: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const evented = server as EventedServer
    evented.once("error", reject)
    server.listen(socketPath, () => {
      evented.removeListener("error", reject)
      resolve()
    })
  })
  if (!isWindowsPipePath(socketPath)) await tightenFilePermissions(socketPath)
}

function isZombie(pid: number): boolean {
  try {
    if (process.platform === "linux") {
      const stat = readFileSync(`/proc/${pid}/stat`, "utf8")
      return stat.slice(stat.lastIndexOf(")") + 2).startsWith("Z")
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

export async function readPidFile(pidPath: string): Promise<number | null> {
  try {
    const raw = await readFile(pidPath, "utf8")
    const pid = Number(raw.trim())
    return Number.isInteger(pid) && pid > 1 ? pid : null
  } catch {
    return null
  }
}

interface OwnershipStamp {
  readonly dev: number
  readonly ino: number
}

export interface SocketOwnershipGuard {
  arm(): Promise<void>
  release(server: Server): Promise<void>
}

export function createSocketOwnershipGuard(options: {
  readonly socketPath: string
  readonly pidPath: string
  readonly watchMs?: number
  readonly onLost: () => void
}): SocketOwnershipGuard {
  const watchMs = options.watchMs ?? DEFAULT_SOCKET_WATCH_MS
  let stamp: OwnershipStamp | null = null
  let lost = false
  let timer: ReturnType<typeof setInterval> | null = null

  const currentStamp = async (): Promise<OwnershipStamp | null | "error"> => {
    try {
      const s = await stat(options.socketPath)
      return { dev: s.dev, ino: s.ino }
    } catch (err) {
      return (err as NodeJS.ErrnoException).code === "ENOENT" ? null : "error"
    }
  }

  const stopTimer = (): void => {
    if (timer) clearInterval(timer)
    timer = null
  }

  const verify = async (): Promise<void> => {
    if (stamp === null || lost) return
    const now = await currentStamp()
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

  return {
    async arm() {
      const now = await currentStamp()
      if (now === null || now === "error") return
      stamp = now
      if (watchMs > 0) {
        timer = setInterval(() => void check(), watchMs)
        timer.unref?.()
      }
    },
    async release(server: Server) {
      stopTimer()
      await verify()
      if (stamp === null || lost) {
        server.unref()
        return
      }
      await new Promise<void>((resolve) => server.close(() => resolve()))
      await unlink(options.socketPath).catch(() => {})
      await unlink(options.pidPath).catch(() => {})
    },
  }
}
