import { samePath } from "../../path-identity.ts"

export const DAEMON_PROTOCOL_VERSION = 5

export const MIN_COMPATIBLE_PROTOCOL_VERSION = 2

export function isProtocolCompatible(args: {
  readonly localVersion: number
  readonly localMin: number
  readonly remoteVersion: number
  readonly remoteMin: number
}): boolean {
  return args.remoteVersion >= args.localMin && args.localVersion >= args.remoteMin
}

export function isDaemonVersionStale(daemonVersion: string | undefined, clientVersion: string): boolean {
  if (!daemonVersion) return false
  return daemonVersion !== clientVersion
}

export function isForeignDaemonHome(daemonHome: string | undefined, clientHome: string): boolean {
  if (!daemonHome) return false
  return !samePath(daemonHome, clientHome)
}
