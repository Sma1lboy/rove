import { samePath } from "../../path-identity.ts"
import { isNewerSemver } from "../../version.ts"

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

export function isClientBehind(daemonVersion: string | undefined, clientVersion: string): boolean {
  return daemonVersion !== undefined && isNewerSemver(daemonVersion, clientVersion)
}

export function isForeignDaemonHome(daemonHome: string | undefined, clientHome: string): boolean {
  if (!daemonHome) return false
  return !samePath(daemonHome, clientHome)
}
