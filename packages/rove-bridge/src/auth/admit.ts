import { type Credential, sharedCredential } from "../transport/push.ts"
import type { BridgeDeps } from "../transport/server.ts"
import { browserOriginAllowed, presentedToken, tokenMatches } from "./auth.ts"
import { LOCAL_CREDENTIAL } from "./local-access.ts"

interface Admitted {
  readonly name: string
  readonly credential: Credential
}

export function admit(
  req: Request,
  at: { readonly local: boolean; readonly from: string; readonly log: (line: string) => void },
  deps: Pick<BridgeDeps, "token" | "deviceOf" | "publicHost" | "tokenInQuery" | "pairingGate">,
): Admitted | Response {
  const origin = req.headers.get("origin")
  if (origin !== null && !browserOriginAllowed(origin, req.headers.get("host"), deps.publicHost ?? null)) {
    at.log(`[rove-bridge] 403 from ${at.from}: cross-origin upgrade from ${origin}`)
    return new Response("forbidden\n", { status: 403 })
  }
  const presented = presentedToken(req, deps.tokenInQuery === true)
  if (tokenMatches(deps.token, presented)) return { name: "shared-token", credential: sharedCredential(deps.token) }
  const device = deps.deviceOf?.(presented)
  if (device && deps.pairingGate?.awaiting(device)) {
    at.log(`[rove-bridge] 403 from ${at.from}: ${device} is waiting to be allowed at this computer`)
    return new Response("awaiting approval\n", { status: 403 })
  }
  if (device) {
    at.log(`[rove-bridge] ${new Date().toISOString()} device ${device} connected from ${at.from}`)
    return { name: device, credential: device }
  }
  if (at.local) return { name: "this-computer", credential: LOCAL_CREDENTIAL }
  at.log(`[rove-bridge] 401 from ${at.from}: missing or wrong bearer token`)
  return new Response("unauthorized\n", { status: 401 })
}

export function stillAdmitted(
  credential: Credential,
  now: { readonly token: string; readonly localOpen: boolean; readonly devices: readonly string[] },
): boolean {
  if (credential === LOCAL_CREDENTIAL) return now.localOpen
  return credential === sharedCredential(now.token) || now.devices.includes(credential)
}

export function logDisconnect(
  conn: { readonly who: string; readonly openedAt: number; readonly lastOp: string },
  code: number,
  log: (line: string) => void = (line) => console.error(line),
): void {
  const secs = ((Date.now() - conn.openedAt) / 1000).toFixed(1)
  log(
    `[rove-bridge] ${new Date().toISOString()} ${conn.who} disconnected code=${code} after ${secs}s last=${conn.lastOp || "-"}`,
  )
}
