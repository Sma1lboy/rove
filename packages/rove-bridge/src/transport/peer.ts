import { isLoopbackHost } from "@sma1lboy/rove-daemon/daemon/infra/frame-check.ts"
import { offersWebSubprotocol } from "../auth/auth.ts"
import { sendOrEnd } from "./outgoing.ts"
import type { ViewingFields } from "./protocol.ts"

export interface Peer {
  readonly surface: "web" | "phone"
  readonly local: boolean
  readonly nativeBrowser?: boolean
}

export function isDesktopUserAgent(userAgent: string | null | undefined): boolean {
  return /\b(?:RoveDesktop|Electron)\//.test(userAgent ?? "")
}

export function peerOf(
  req: Request,
  address: string | undefined,
  deps: {
    readonly access?: unknown
    readonly publicHost?: string | null
    readonly tokenInQuery?: boolean
    readonly directIngress?: boolean
  },
): Peer {
  const surface = offersWebSubprotocol(req) ? "web" : "phone"
  const origin = req.headers.get("origin")
  let viaTunnel = deps.access !== undefined || deps.tokenInQuery === true || deps.directIngress === true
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
  const local = loopback && !viaTunnel && !tunnelHeader
  const nativeBrowser = surface === "web" && local && isDesktopUserAgent(req.headers.get("user-agent"))
  return { surface, local, ...(nativeBrowser ? { nativeBrowser: true } : {}) }
}

export function viewingFields(
  args: Readonly<Record<string, unknown>>,
  peer: Peer,
  caps?: { readonly localProxy?: boolean; readonly nativeBrowser?: boolean },
): ViewingFields {
  const flag = (key: string) => (typeof args[key] === "boolean" ? (args[key] as boolean) : undefined)
  const [panel, panelOpen, narrow] = [flag("panel"), flag("panelOpen"), flag("narrow")]
  const nativeBrowser =
    peer.surface === "web" && peer.local
      ? (flag("nativeBrowser") ?? (caps?.nativeBrowser || peer.nativeBrowser ? true : undefined))
      : undefined
  const localProxy = peer.surface === "web" ? (flag("localProxy") ?? (caps?.localProxy ? true : undefined)) : undefined
  return {
    surface: peer.surface,
    local: peer.local,
    ...(panel !== undefined && peer.surface === "web" ? { panel } : {}),
    ...(panelOpen !== undefined ? { panelOpen } : {}),
    ...(peer.surface === "web" && Array.isArray(args.panelClosed) ? { panelClosed: args.panelClosed } : {}),
    ...(narrow !== undefined ? { narrow } : {}),
    ...(nativeBrowser !== undefined ? { nativeBrowser } : {}),
    ...(localProxy !== undefined ? { localProxy } : {}),
  }
}

export function sendFrame(
  ws: { readonly data: { readonly peer: Peer } } & Parameters<typeof sendOrEnd>[0],
  frame: string,
): void {
  sendOrEnd(ws, frame, !ws.data.peer.local)
}
