import { timingSafeEqual } from "node:crypto"

export interface PreviewSite {
  readonly own: string
  readonly rove: string
}

export const OPEN_PATH = "/__rove/open"
export const HERE_PATH = "/__rove/here"
export const TO_PATH = "/__rove/to"
export const COOKIE_PATH = "/__rove/cookie"

const secure = (own: string): boolean => own.startsWith("https:")

const portOf = (own: string): string => new URL(own).port

export const passName = (own: string): string => (secure(own) ? "__Host-rove_preview" : `rove_preview_${portOf(own)}`)

export const revisionName = (own: string): string => `rove_cookies_${portOf(own) || "443"}`

export const passCookie = (own: string, secret: string): string =>
  `${passName(own)}=${secret}; Path=/; HttpOnly; SameSite=Strict${secure(own) ? "; Secure" : ""}`

export const revisionCookie = (own: string, revision: string): string =>
  `${revisionName(own)}=${revision}; Path=/; SameSite=Strict${secure(own) ? "; Secure" : ""}`

export function holdsPass(req: Request, own: string, secret: string): boolean {
  const want = Buffer.from(secret)
  const prefix = `${passName(own)}=`
  return (req.headers.get("cookie") ?? "").split(";").some((part) => {
    const pair = part.trim()
    const got = Buffer.from(pair.startsWith(prefix) ? pair.slice(prefix.length) : "")
    return got.length === want.length && timingSafeEqual(got, want)
  })
}

export function opensPage(req: Request): boolean {
  const into = req.headers.get("sec-fetch-dest")
  return (
    req.method === "GET" &&
    (req.headers.get("accept") ?? "").includes("text/html") &&
    (into === null ||
      into === "document" ||
      into === "iframe" ||
      into === "frame" ||
      (into === "empty" && req.headers.get("sec-fetch-mode") === "navigate"))
  )
}

function sentFrom(req: Request): string | null {
  const origin = req.headers.get("origin")
  if (origin !== null) return origin
  const referer = req.headers.get("referer")
  if (referer === null) return null
  return URL.parse(referer)?.origin ?? "null"
}

export function comesFromItself(req: Request, own: string): boolean {
  if (req.headers.get("upgrade") !== null) return req.headers.get("origin") === own
  const site = req.headers.get("sec-fetch-site")
  return site === null ? sentFrom(req) === own : site === "same-origin"
}

export function mayAsk(req: Request, { own, rove }: PreviewSite): boolean {
  if (comesFromItself(req, own)) return true
  if (req.headers.get("upgrade") !== null || !opensPage(req)) return false
  return sentFrom(req) === rove || req.headers.get("sec-fetch-site") === "none"
}
