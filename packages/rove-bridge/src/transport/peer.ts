import { appendFileSync } from "node:fs"
import { isLoopbackHost } from "@sma1lboy/rove-daemon/daemon/infra/frame-check.ts"
import { offersWebSubprotocol } from "../auth/auth.ts"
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
    ...(narrow !== undefined ? { narrow } : {}),
    ...(nativeBrowser !== undefined ? { nativeBrowser } : {}),
    ...(localProxy !== undefined ? { localProxy } : {}),
  }
}

export function sendFrame(
  ws: { readonly data: { readonly peer: Peer }; send(frame: string, compress?: boolean): unknown },
  frame: string,
): void {
  const log = process.env.ROVE_SEND_LOG
  if (!log) return void ws.send(frame, !ws.data.peer.local)
  const line = ws as unknown as { getBufferedAmount(): number }
  const before = line.getBufferedAmount()
  const result = ws.send(frame, process.env.ROVE_SEND_ZIP === "1" || !ws.data.peer.local)
  appendFileSync(log, `${JSON.stringify({ t: Date.now(), head: frame.slice(0, 60), chars: frame.length, result, before, after: line.getBufferedAmount() })}\n`)
}
