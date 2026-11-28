/** The relay side of a bridge run: the agent and its loopback ingress, the saved relay, a paired phone's name. */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { hostname as osHostname } from "node:os"
import { dirname, join } from "node:path"
import { RelayAgent } from "@hsinsekai-nanami/agent"
import { listDevices, loadOrCreateToken, noteDeviceSeen, pruneUnpaired, revokeDevice } from "./auth.ts"
import type { CredentialSockets } from "./credential-sockets.ts"
import { roveAppOf } from "./protocol.ts"
import { type BridgeDeps, startBridgeServer } from "./server.ts"
import { loginDeviceName } from "./web-login.ts"

/**
 * `--preset relay`: a second loopback listener that only the relay agent dials. The agent opens its
 * sockets with no headers, so this one listener takes the token from `?token=`; the bearer token
 * is still required, the relay's E2E layer is on top of it.
 */
export function startRelay(
  deps: BridgeDeps,
  server: string,
  bridgeDir: string,
  rotate: boolean,
): { code: string; server: string } {
  // Same shape as relay-kit's generateCode (32 random bytes, base64url), owner-only like the token.
  const code = loadOrCreateToken(join(bridgeDir, "relay-code"), rotate)
  // Shares `deps.login` (and its lockout): under this preset it already trusts no forwarded IP.
  const ingress = startBridgeServer(relayIngressDeps(deps), { hostname: "127.0.0.1", port: 0 })
  const agent = new RelayAgent({ serverUrl: server, code, localPort: ingress.port ?? 0, deviceName: osHostname() })
  agent.start()
  return { code, server }
}

/**
 * The relay agent dials this listener from loopback with no forwarded headers, so every relayed browser would look
 * like this computer's own: its sockets never get the `open` sign-in mode's tokenless pass, even when the main
 * listener (a plain local run that started the relay from Settings) does.
 */
export function relayIngressDeps(deps: BridgeDeps): BridgeDeps {
  return {
    ...deps,
    tokenInQuery: true,
    ...(deps.signIn ? { signIn: { ...deps.signIn, opens: () => false } } : {}),
  }
}

/**
 * One relay agent per home: two agents on one code take the pairing from each other, and every switch drops the
 * paired phones. The first live bridge holds it (`relay-agent.pid`); a later one leaves the relay to it.
 * ponytail: a pid reused by an unrelated process after a crash keeps the claim until that process exits.
 */
export function claimRelay(bridgeDir: string, pid = process.pid): boolean {
  const lock = join(bridgeDir, "relay-agent.pid")
  const holder = existsSync(lock) ? Number(readFileSync(lock, "utf8")) : 0
  if (holder > 0 && holder !== pid && alive(holder)) return false
  writeFileSync(lock, String(pid), { mode: 0o600 })
  return true
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    // EPERM: alive, someone else's.
    return (err as NodeJS.ErrnoException).code === "EPERM"
  }
}

/** Remembered in `config.json`, so the next start dials the relay a paired phone uses. */
export function saveRelayServer(configPath: string, server: string): void {
  const raw: unknown = existsSync(configPath) ? JSON.parse(readFileSync(configPath, "utf8")) : {}
  const rest = raw && typeof raw === "object" ? raw : {}
  mkdirSync(dirname(configPath), { recursive: true, mode: 0o700 })
  writeFileSync(configPath, `${JSON.stringify({ ...rest, relayServer: server }, null, 2)}\n`, { mode: 0o600 })
}

const PHONE_PREFIX = "phone-"
/** How long a shown pairing code waits for its first connection. */
export const PHONE_PAIR_WINDOW_MS = 15 * 60_000

export function phoneDeviceName(devicesPath: string, now: Date): string {
  return loginDeviceName(devicesPath, now, PHONE_PREFIX.slice(0, -1))
}

/**
 * `BridgeDeps.phones`: the phones that connected with a token `phone.pair` minted. A code never scanned is not a
 * phone yet; a sign-in's or `--device`'s token is not a phone here.
 */
export function pairedPhones(devicesPath: string, sockets: CredentialSockets): NonNullable<BridgeDeps["phones"]> {
  return {
    // Every connection says hello, so this stamps browsers' device tokens too; a non-device credential is a no-op.
    seen: (credential, userAgent) => {
      noteDeviceSeen(devicesPath, credential, userAgent)
      // A re-pair: the app on a phone already listed connects with a newer code. The older codes it held go.
      const deviceId = roveAppOf(userAgent)?.deviceId
      const self = listDevices(devicesPath).find((d) => d.name === credential)
      if (!deviceId || !self || !credential.startsWith(PHONE_PREFIX)) return
      for (const d of listDevices(devicesPath)) {
        const older = d.name.startsWith(PHONE_PREFIX) && d.createdAt < self.createdAt
        if (!older || roveAppOf(d.userAgent)?.deviceId !== deviceId) continue
        revokeDevice(devicesPath, d.name)
        sockets.closeCredential(d.name, "re-paired")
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
      return true
    },
  }
}
