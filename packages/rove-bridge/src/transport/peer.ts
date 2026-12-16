import { isLoopbackHost } from "@sma1lboy/rove-daemon/daemon/frame-check"
import { offersWebSubprotocol } from "../auth/auth.ts"
import type { ViewingFields } from "./protocol.ts"

export interface Peer {
  readonly surface: "web" | "phone"
  readonly local: boolean
}

export function peerOf(
  req: Request,
  address: string | undefined,
  deps: { readonly access?: unknown; readonly publicHost?: string | null; readonly tokenInQuery?: boolean },
): Peer {
  const surface = offersWebSubprotocol(req) ? "web" : "phone"
  const origin = req.headers.get("origin")
  let viaTunnel = deps.access !== undefined || deps.tokenInQuery === true
  if (origin !== null && deps.publicHost) {
    try {
      viaTunnel ||= new URL(origin).hostname === deps.publicHost.toLowerCase()
    } catch {
      viaTunnel = true
    }
  }
  const tunnelHeader = ["cf-connecting-ip", "cf-access-jwt-assertion", "x-forwarded-for", "forwarded"].some((name) =>
    req.headers.has(name),
  )
  const loopback = address !== undefined && isLoopbackHost(address.replace(/^::ffff:/i, ""))
  return { surface, local: loopback && !viaTunnel && !tunnelHeader }
}

export function viewingFields(args: Readonly<Record<string, unknown>>, peer: Peer): ViewingFields {
  const flag = (key: string) => (typeof args[key] === "boolean" ? (args[key] as boolean) : undefined)
  const [panel, panelOpen, narrow] = [flag("panel"), flag("panelOpen"), flag("narrow")]
  return {
    surface: peer.surface,
    local: peer.local,
    ...(panel !== undefined && peer.surface === "web" ? { panel } : {}),
    ...(panelOpen !== undefined ? { panelOpen } : {}),
    ...(narrow !== undefined ? { narrow } : {}),
  }
}

export function sendFrame(
  ws: { readonly data: { readonly peer: Peer }; send(frame: string, compress?: boolean): unknown },
  frame: string,
): void {
  ws.send(frame, !ws.data.peer.local)
}
