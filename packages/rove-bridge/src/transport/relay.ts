import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { hostname as osHostname } from "node:os"
import { dirname, join } from "node:path"
import { RelayAgent } from "@hsinsekai-nanami/agent"
import { isProcessAlive as alive } from "@sma1lboy/rove-daemon/daemon/infra/paths.ts"
import type { SpaceRelay } from "@sma1lboy/rove-mod-sdk/contract"
import {
  PAIRED_PREFIX as PHONE_PREFIX,
  listDevices,
  loadOrCreateToken,
  noteDeviceSeen,
  pruneUnpaired,
  revokeDevice,
} from "../auth/auth.ts"
import type { CredentialSockets } from "../auth/credential-sockets.ts"
import { loginDeviceName } from "../auth/web-login.ts"
import { MediaBudget } from "./media-budget.ts"
import { BridgeError, pushEvent, roveAppOf } from "./protocol.ts"
import { type BridgeDeps, startBridgeServer } from "./server.ts"

export interface RelayRef {
  current: { code: string; server: string; stop(): void } | null
}

export const relayPlace = (relay: RelayRef["current"]): SpaceRelay | undefined =>
  relay ? { origin: relay.server, id: createHash("sha256").update(relay.code).digest("hex").slice(0, 12) } : undefined

export function startRelay(
  deps: BridgeDeps,
  server: string,
  bridgeDir: string,
  rotate: boolean,
): NonNullable<RelayRef["current"]> {
  const code = loadOrCreateToken(join(bridgeDir, "relay-code"), rotate)
  const mediaBudget = new MediaBudget(join(bridgeDir, "relay-media.json"))
  const ingress = startBridgeServer({ ...relayIngressDeps(deps), mediaBudget }, { hostname: "127.0.0.1", port: 0 })
  const agent = new RelayAgent({ serverUrl: server, code, localPort: ingress.port ?? 0, deviceName: osHostname() })
  agent.start()
  writeFileSync(join(bridgeDir, INGRESS_FILE), `${process.pid}\n${ingress.port}`, { mode: 0o600 })
  return { code, server, stop: () => agent.stop() }
}

const INGRESS_FILE = "relay-ingress"

export function relayHolderPort(bridgeDir: string): number | null {
  const path = join(bridgeDir, INGRESS_FILE)
  const [pid = 0, port = 0] = existsSync(path) ? readFileSync(path, "utf8").split("\n").map(Number) : []
  return pid > 0 && pid !== process.pid && port > 0 && alive(pid) ? port : null
}

export function holderClient(
  port: number,
  token: string,
): (op: string, args: Readonly<Record<string, unknown>>) => Promise<unknown> {
  let ws: WebSocket | null = null
  let ready: Promise<WebSocket> | null = null
  let nextId = 0
  const waiting = new Map<number, PromiseWithResolvers<unknown>>()
  const open = (): Promise<WebSocket> => {
    if (ready) return ready
    const sock = new WebSocket(`ws://127.0.0.1:${port}/?token=${encodeURIComponent(token)}`)
    ws = sock
    const opened = Promise.withResolvers<WebSocket>()
    sock.onopen = () => opened.resolve(sock)
    sock.onmessage = (ev) => {
      const frame = JSON.parse(String(ev.data)) as {
        id?: number
        ok?: boolean
        result?: unknown
        error?: { code: string; message: string }
      }
      const wait = frame.id === undefined ? undefined : waiting.get(frame.id)
      if (!wait || frame.id === undefined) return
      waiting.delete(frame.id)
      if (frame.ok) wait.resolve(frame.result)
      else wait.reject(new BridgeError(frame.error?.code ?? "INTERNAL", frame.error?.message ?? "relay holder failed"))
    }
    sock.onclose = () => {
      if (ws === sock) [ws, ready] = [null, null]
      const lost = new BridgeError("RELAY_HELD", `the rove --web holding the relay (127.0.0.1:${port}) did not answer`)
      opened.reject(lost)
      for (const wait of waiting.values()) wait.reject(lost)
      waiting.clear()
    }
    ready = opened.promise
    return ready
  }
  return async (op, args) => {
    const sock = await open()
    const id = ++nextId
    const wait = Promise.withResolvers<unknown>()
    waiting.set(id, wait)
    sock.send(JSON.stringify({ id, op, args }))
    const timer = setTimeout(() => {
      waiting.delete(id)
      wait.reject(new BridgeError("RELAY_HELD", `the rove --web holding the relay (127.0.0.1:${port}) timed out`))
    }, 10_000)
    return wait.promise.finally(() => clearTimeout(timer))
  }
}

export function relayHolder(
  bridgeDir: string,
  token: string,
  holdsItself: () => boolean,
): () => ReturnType<typeof holderClient> | null {
  let held: { port: number; ask: ReturnType<typeof holderClient> } | null = null
  return () => {
    const port = holdsItself() ? null : relayHolderPort(bridgeDir)
    if (port === null) return null
    if (held?.port !== port) held = { port, ask: holderClient(port, token) }
    return held.ask
  }
}

export function relayIngressDeps(deps: BridgeDeps): BridgeDeps {
  const { access: _cloudflaredOnly, direct: _domainOnly, ...rest } = deps
  return {
    ...rest,
    tokenInQuery: true,
    ...(deps.signIn ? { signIn: { ...deps.signIn, opens: () => false } } : {}),
  }
}

function bornAt(pid: number): string {
  try {
    return execFileSync("ps", ["-o", "lstart=", "-p", String(pid)], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim()
  } catch {
    return ""
  }
}

export function claimRelay(bridgeDir: string, pid = process.pid, born: (pid: number) => string = bornAt): boolean {
  const lock = join(bridgeDir, "relay-agent.pid")
  const [holderPid = "", holderBorn = ""] = existsSync(lock) ? readFileSync(lock, "utf8").split("\n") : []
  const holder = Number(holderPid)
  if (holder > 0 && holder !== pid && alive(holder)) {
    const now = holderBorn && born(holder)
    if (!now || now === holderBorn) return false
  }
  writeFileSync(lock, `${pid}\n${born(pid)}`, { mode: 0o600 })
  return true
}

export function freeRelay(bridgeDir: string): void {
  rmSync(join(bridgeDir, "relay-agent.pid"), { force: true })
}

export function relayHeld(bridgeDir: string): BridgeError {
  const lock = join(bridgeDir, "relay-agent.pid")
  const pid = existsSync(lock) ? readFileSync(lock, "utf8").split("\n")[0] : "?"
  return new BridgeError(
    "RELAY_HELD",
    `another rove --web on this computer (pid ${pid}) holds the relay but has not started it: restart that one`,
  )
}

export function saveRelayServer(configPath: string, server: string): void {
  const raw: unknown = existsSync(configPath) ? JSON.parse(readFileSync(configPath, "utf8")) : {}
  const rest = raw && typeof raw === "object" ? raw : {}
  mkdirSync(dirname(configPath), { recursive: true, mode: 0o700 })
  writeFileSync(configPath, `${JSON.stringify({ ...rest, relayServer: server }, null, 2)}\n`, { mode: 0o600 })
}

export const PHONE_PAIR_WINDOW_MS = 15 * 60_000

export function phoneDeviceName(devicesPath: string, now: Date): string {
  return loginDeviceName(devicesPath, now, PHONE_PREFIX.slice(0, -1))
}

export function pairedPhones(
  devicesPath: string,
  sockets: CredentialSockets,
  onRevoked?: (device: string) => void,
): NonNullable<BridgeDeps["phones"]> {
  const changed = () => sockets.broadcast(pushEvent("phones", {}))
  return {
    seen: (credential, userAgent) => {
      noteDeviceSeen(devicesPath, credential, userAgent)
      if (credential.startsWith(PHONE_PREFIX)) queueMicrotask(changed)
      const deviceId = roveAppOf(userAgent)?.deviceId
      const self = listDevices(devicesPath).find((d) => d.name === credential)
      if (!deviceId || !self || !credential.startsWith(PHONE_PREFIX)) return
      for (const d of listDevices(devicesPath)) {
        const older = d.name.startsWith(PHONE_PREFIX) && d.createdAt < self.createdAt
        if (!older || roveAppOf(d.userAgent)?.deviceId !== deviceId) continue
        revokeDevice(devicesPath, d.name)
        sockets.closeCredential(d.name, "re-paired")
        onRevoked?.(d.name)
      }
    },
    list: () =>
      pruneUnpaired(devicesPath).flatMap((d) =>
        d.name.startsWith(PHONE_PREFIX) && d.lastSeenAt
          ? [
              {
                device: d.name,
                pairedAt: d.createdAt,
                lastSeenAt: d.lastSeenAt,
                ...(d.userAgent ? { userAgent: d.userAgent } : {}),
                connected: sockets.holds(d.name),
              },
            ]
          : [],
      ),
    forget: (device) => {
      if (!device.startsWith(PHONE_PREFIX) || !revokeDevice(devicesPath, device)) return false
      sockets.closeCredential(device, "unpaired")
      onRevoked?.(device)
      changed()
      return true
    },
  }
}
