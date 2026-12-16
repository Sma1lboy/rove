import { appendFile, mkdir, rename, stat } from "node:fs/promises"
import { dirname } from "node:path"
import { DEFAULT_LOG_ROTATE_CAP_BYTES, shouldRotateLog } from "../daemon/infra/log-rotate.ts"
import { defaultClientLogPath } from "../daemon/infra/paths.ts"
import { createProcessCrashRegistrar, describeUnknownError } from "../daemon/infra/process-crash-handlers.ts"

let context = "client"

export function setClientLogContext(ctx: string): void {
  context = ctx
}

function coerceError(err: unknown): { message: string; stack?: string } {
  if (err instanceof Error) return { message: err.message, stack: err.stack }
  return { message: describeUnknownError(err) }
}

export function formatClientEntry(subsystem: string, message: string, now: Date = new Date()): string {
  return `[${now.toISOString()}] client ${context} [${subsystem}] pid=${process.pid}: ${message}\n`
}

let warnedOnce = false

function warnOnce(): void {
  if (warnedOnce) return
  warnedOnce = true
  try {
    process.stderr.write("[rove] client log write failed; continuing without it\n")
  } catch {}
}

let writeChain: Promise<void> = Promise.resolve()

async function rotateClientLogIfNeeded(path: string): Promise<void> {
  try {
    const { size } = await stat(path)
    if (!shouldRotateLog(size, DEFAULT_LOG_ROTATE_CAP_BYTES)) return
    await rename(path, `${path}.old`)
  } catch {}
}

function append(line: string, logPath?: string): void {
  const path = logPath ?? defaultClientLogPath()
  writeChain = writeChain
    .then(async () => {
      await rotateClientLogIfNeeded(path)
      try {
        await appendFile(path, line)
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
          await mkdir(dirname(path), { recursive: true })
          await appendFile(path, line)
        } else {
          throw err
        }
      }
    })
    .catch(() => warnOnce())
}

export function flushClientLog(): Promise<void> {
  return writeChain
}

export function logClient(subsystem: string, message: string, logPath?: string): void {
  append(formatClientEntry(subsystem, message), logPath)
}

export function logClientError(subsystem: string, err: unknown): void {
  const e = coerceError(err)
  append(formatClientEntry(subsystem, e.stack ?? e.message))
}

const crashHandlers = createProcessCrashRegistrar()

export function installClientCrashHandlers(): void {
  crashHandlers.install(
    (reason) => logClientError("crash-net", reason),
    (err) => logClientError("crash-net", err),
  )
}

export function resetClientCrashHandlersForTest(): void {
  crashHandlers.reset()
}
