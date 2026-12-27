import { randomInt } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { deriveRoutingToken, sha256Hex } from "@hsinsekai-nanami/core"
import WebSocket from "ws"
import { homeDir } from "../../env.ts"

export const DEFAULT_RELAY_SERVER = "https://relay.sma1lboy.me"

export function relayServer(flag?: string, home = homeDir()): string {
  if (flag) return checkedServer(flag)
  const config = join(home, ".rove", "bridge", "config.json")
  let saved: { relayServer?: unknown } = {}
  try {
    saved = existsSync(config) ? JSON.parse(readFileSync(config, "utf8")) : {}
  } catch {}
  return typeof saved.relayServer === "string" && saved.relayServer
    ? checkedServer(saved.relayServer)
    : DEFAULT_RELAY_SERVER
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"])

export function checkedServer(raw: string): string {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new Error(`relay server "${raw}" is not a URL (e.g. https://relay.example.com)`)
  }
  const plain = url.protocol === "http:" && LOOPBACK.has(url.hostname)
  if ((url.protocol !== "https:" && !plain) || url.username || url.password || url.search || url.hash) {
    throw new Error(
      `relay server "${raw}" must be an https:// URL (http:// only on this computer), with no login, query or fragment`,
    )
  }
  return `${url.origin}${url.pathname}`.replace(/\/+$/, "")
}

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
const CODE_LENGTH = 8

export function newPairingCode(): string {
  let raw = ""
  for (let i = 0; i < CODE_LENGTH; i++) raw += ALPHABET[randomInt(ALPHABET.length)]
  return formatCode(raw)
}

function formatCode(raw: string): string {
  return raw.match(/.{1,4}/g)?.join("-") ?? raw
}

export function normalizePairingCode(typed: string): string | null {
  const raw = typed.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1")
  if (raw.length !== CODE_LENGTH || [...raw].some((c) => !ALPHABET.includes(c))) return null
  return formatCode(raw)
}

export function pairingRoomSecret(code: string): string {
  return `rove-machine-pair/v1:${code}`
}

function wsBase(server: string): string {
  return server.replace(/\/+$/, "").replace(/^http/, "ws")
}

export async function agentUrl(server: string, secret: string): Promise<{ url: string; tokenHash: string }> {
  const tokenHash = await sha256Hex(await deriveRoutingToken(secret))
  return { url: `${wsBase(server)}/agent?th=${tokenHash}`, tokenHash }
}

export async function clientUrl(server: string, secret: string): Promise<string> {
  return `${wsBase(server)}/c/${await deriveRoutingToken(secret)}/__alma_e2e__`
}

export function openSocket(url: string): WebSocket {
  return new WebSocket(url, { maxPayload: 64 * 1024 * 1024, handshakeTimeout: 15_000 })
}

export function wireMessage(data: WebSocket.RawData, isBinary: boolean): string | Uint8Array {
  if (!isBinary) return data.toString()
  const buf = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data as ArrayBuffer)
  return new Uint8Array(buf)
}

const HEARTBEAT_MS = 15_000

export function heartbeat(ws: WebSocket): () => void {
  let waiting = false
  ws.on("pong", () => {
    waiting = false
  })
  const timer = setInterval(() => {
    if (ws.readyState !== WebSocket.OPEN) return
    if (waiting) return void ws.terminate()
    waiting = true
    ws.ping()
  }, HEARTBEAT_MS)
  timer.unref?.()
  return () => clearInterval(timer)
}

export type StreamKind = "daemon" | "pty" | "exec" | "port"

export interface PortRequest {
  readonly port: number
  readonly address: "127.0.0.1" | "::1"
}

export interface ExecRequest {
  readonly cmd: string
  readonly cwd?: string
  readonly timeoutMs?: number
}

export const PORT_CLOSED = "nothing listens on that port"
export const PORT_REFUSED = "not a port on this computer"

export type LinkFrame =
  | {
      readonly t: "open"
      readonly sid: number
      readonly k: StreamKind
      readonly x?: ExecRequest
      readonly p?: PortRequest
    }
  | { readonly t: "d"; readonly sid: number; readonly b: string; readonly c?: 2 }
  | { readonly t: "eof"; readonly sid: number }
  | { readonly t: "x"; readonly sid: number; readonly e?: string; readonly code?: number }
  | { readonly t: "forget" }
  | { readonly t: "forgot" }

export const DATA_CHUNK = 32 * 1024
