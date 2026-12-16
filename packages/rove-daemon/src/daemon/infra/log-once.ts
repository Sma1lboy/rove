import { logDaemonInfo } from "./crash-log.ts"

const lastLogged = new Map<string, string>()

export function logOncePerChange(key: string, subsystem: string, message: string | undefined): void {
  if (message === undefined) {
    lastLogged.delete(key)
    return
  }
  if (lastLogged.get(key) === message) return
  lastLogged.set(key, message)
  logDaemonInfo(subsystem, message)
}
