
import { timingSafeEqual } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

const STATE_DIR = ".rove"
const LEGACY_STATE_DIR = ".rove"
const TOKEN_FILE = "web-token"

export function webTokenPath(env = process.env) {
  const home = env.ROVE_HOME_DIR ?? homedir()
  const canonical = join(home, STATE_DIR, TOKEN_FILE)
  if (existsSync(canonical)) return canonical
  const legacy = join(home, LEGACY_STATE_DIR, TOKEN_FILE)
  return existsSync(legacy) ? legacy : canonical
}

let cached = ""

export function expectedPtyToken(env = process.env) {
  if (cached) return cached
  try {
    cached = readFileSync(webTokenPath(env), "utf8").trim()
  } catch {
  }
  return cached
}

export function presentedPtyToken(headers, url) {
  const header = headers?.authorization
  if (typeof header === "string") {
    const match = /^Bearer\s+(.+)$/i.exec(header.trim())
    if (match) return match[1].trim()
  }
  return url?.searchParams?.get("token") ?? null
}

export function ptyTokenAccepted(presented, expected) {
  if (!presented || !expected) return false
  const a = Buffer.from(presented)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

export function ptyRequestAuthorized(headers, url, env = process.env) {
  return ptyTokenAccepted(presentedPtyToken(headers, url), expectedPtyToken(env))
}

export function resetPtyTokenCache() {
  cached = ""
}
