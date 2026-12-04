import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { hostname as osHostname } from "node:os"
import { dirname, join } from "node:path"
import { RelayAgent } from "@hsinsekai-nanami/agent"
import {
  PAIRED_PREFIX as PHONE_PREFIX,
  listDevices,
  loadOrCreateToken,
  noteDeviceSeen,
  pruneUnpaired,
  revokeDevice,
} from "./auth.ts"
import type { CredentialSockets } from "./credential-sockets.ts"
import { roveAppOf } from "./protocol.ts"
import { type BridgeDeps, startBridgeServer } from "./server.ts"
import { loginDeviceName } from "./web-login.ts"

export function startRelay(
  deps: BridgeDeps,
  server: string,
  bridgeDir: string,
  rotate: boolean,
): { code: string; server: string } {
  const code = loadOrCreateToken(join(bridgeDir, "relay-code"), rotate)
  const ingress = startBridgeServer(relayIngressDeps(deps), { hostname: "127.0.0.1", port: 0 })
  const agent = new RelayAgent({ serverUrl: server, code, localPort: ingress.port ?? 0, deviceName: osHostname() })
  agent.start()
  return { code, server }
}

export function relayIngressDeps(deps: BridgeDeps): BridgeDeps {
  return {
    ...deps,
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

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM"
  }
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
  return {
    seen: (credential, userAgent) => {
      noteDeviceSeen(devicesPath, credential, userAgent)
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
      return true
    },
  }
}
