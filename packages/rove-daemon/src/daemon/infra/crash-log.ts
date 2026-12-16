import { createProcessCrashRegistrar, describeUnknownError } from "./process-crash-handlers.ts"

function toError(err: unknown): Error {
  if (err instanceof Error) return err
  return new Error(describeUnknownError(err))
}

export function formatCrashEntry(
  kind: "uncaughtException" | "unhandledRejection",
  err: unknown,
  now: Date = new Date(),
): string {
  const e = toError(err)
  return `[${now.toISOString()}] daemon ${kind}: ${e.stack ?? `${e.name}: ${e.message}`}\n`
}

export function formatDaemonError(subsystem: string, err: unknown, now: Date = new Date()): string {
  const e = toError(err)
  return `[${now.toISOString()}] daemon error [${subsystem}]: ${e.stack ?? `${e.name}: ${e.message}`}\n`
}

export function logDaemonError(subsystem: string, err: unknown): void {
  process.stderr.write(formatDaemonError(subsystem, err))
}

export function formatDaemonInfo(subsystem: string, message: string, now: Date = new Date()): string {
  return `[${now.toISOString()}] daemon [${subsystem}]: ${message}\n`
}

export function logDaemonInfo(subsystem: string, message: string): void {
  process.stderr.write(formatDaemonInfo(subsystem, message))
}

const crashHandlers = createProcessCrashRegistrar()

export function installDaemonCrashHandlers(log: (line: string) => void = (l) => process.stderr.write(l)): void {
  crashHandlers.install(
    (reason) => log(formatCrashEntry("unhandledRejection", reason)),
    (err) => log(formatCrashEntry("uncaughtException", err)),
  )
}

export function resetDaemonCrashHandlersForTest(): void {
  crashHandlers.reset()
}
