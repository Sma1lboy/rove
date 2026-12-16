import type { BridgeArgs } from "../cli-args.ts"

export const LOCAL_CREDENTIAL = "local"

const LOOPBACK_ADDRESS = /^(127\.|::1$|::ffff:127\.)/
const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i
const FORWARDED = [
  "cf-connecting-ip",
  "forwarded",
  "via",
  "x-forwarded-for",
  "x-forwarded-host",
  "x-forwarded-proto",
  "x-real-ip",
]

export function plainLocalRun(args: Pick<BridgeArgs, "preset" | "hosts" | "publicHost" | "relayServer">): boolean {
  return (
    args.preset === "none" &&
    args.publicHost === null &&
    args.relayServer === null &&
    args.hosts.every((host) => LOOPBACK_HOST.test(host.includes(":") && !host.startsWith("[") ? `[${host}]` : host))
  )
}

export function directFromThisComputer(req: Request, peer: string | undefined): boolean {
  if (!peer || !LOOPBACK_ADDRESS.test(peer)) return false
  if (!LOOPBACK_HOST.test(req.headers.get("host") ?? "")) return false
  return FORWARDED.every((name) => !req.headers.has(name))
}
