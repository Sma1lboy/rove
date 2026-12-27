import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { DEFAULT_RELAY_SERVER } from "../../cli-args.ts"
import type { LocalCookieJar } from "../local-proxy-cookies.ts"
import { BridgeError } from "../protocol.ts"
import { type VapidKeys, b64url, generateVapidKeys, signP256 } from "../web-push.ts"
import { COOKIE_PATH, type PreviewSite } from "./preview-gate.ts"

const NONCE = /^[0-9a-f]{32}$/
const MAX_COOKIE_CHARS = 8192

export const HOSTED_PREVIEW_HOST = "*.preview.rove.run"

export const PAGE_COOKIES_HEADER = "x-rove-cookies"

export interface RelayPreviewOptions {
  readonly host: string | null
  readonly keyPath: string
  readonly relay: () => string | undefined
}

export interface PreviewProof {
  readonly key: string
  readonly port: number
  readonly parent: string
  readonly signature: string
}

export const previewLabel = (key: string, place: number): string =>
  createHash("sha256").update(`rove-preview\n${key}\n${place}`).digest("hex").slice(0, 32)

function keysAt(path: string): VapidKeys {
  if (existsSync(path)) return JSON.parse(readFileSync(path, "utf8")) as VapidKeys
  const fresh = generateVapidKeys()
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  writeFileSync(path, `${JSON.stringify(fresh)}\n`, { mode: 0o600 })
  return fresh
}

export class RelayPreviews {
  private keys: VapidKeys | null = null

  constructor(private readonly opts?: RelayPreviewOptions) {}

  siteFor(place: number): PreviewSite {
    const { keys, host, relay } = this.ready()
    return { own: `https://${host.replace("*", previewLabel(keys.publicKey, place))}`, rove: relay }
  }

  prove(place: number, nonce: string): PreviewProof {
    if (!NONCE.test(nonce)) throw new BridgeError("BAD_ARGS", "nonce must be 32 hex digits")
    const { keys, relay } = this.ready()
    const signature = b64url(signP256(`rove-preview\n${nonce}\n${place}\n${relay}`, keys))
    return { key: keys.publicKey, port: place, parent: relay, signature }
  }

  offered(): boolean {
    return this.host() !== null
  }

  private host(): string | null {
    return this.opts?.host ?? (this.opts?.relay() === DEFAULT_RELAY_SERVER ? HOSTED_PREVIEW_HOST : null)
  }

  private ready() {
    const { relay, keyPath } = this.opts ?? {}
    const host = this.host()
    const at = relay?.()
    if (!host || !keyPath || !at) throw new BridgeError("PREVIEW_OFF", "previews over the relay have no address here")
    this.keys ??= keysAt(keyPath)
    return { keys: this.keys, host, relay: at }
  }
}

interface Viewed {
  readonly credential: string
  readonly place: number
  readonly targetPath: string
}

export function tellPageCookies(headers: Headers, cookies: LocalCookieJar, target: Viewed, path: string): void {
  const text = encodeURIComponent(cookies.pageCookies(target.credential, target.place, path))
  headers.set(PAGE_COOKIES_HEADER, `${cookies.revision()} ${text}`)
}

export async function pageWroteCookie(req: Request, cookies: LocalCookieJar, target: Viewed): Promise<Response | null> {
  const url = new URL(target.targetPath, "http://localhost")
  if (url.pathname !== COOKIE_PATH || req.method !== "POST") return null
  const path = url.searchParams.get("path") ?? "/"
  cookies.storeFromPage(target.credential, target.place, (await req.text()).slice(0, MAX_COOKIE_CHARS), path)
  const headers = new Headers({ "Cache-Control": "no-store" })
  tellPageCookies(headers, cookies, target, path)
  return new Response(null, { status: 204, headers })
}
