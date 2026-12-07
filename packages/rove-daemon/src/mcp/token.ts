import { randomBytes, timingSafeEqual } from "node:crypto"
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { ROVE_STATE_DIR_BASENAME, readRoveHomeDirEnv } from "../compat-env.ts"

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,128}$/

export function defaultMcpTokenPath(homeDir?: string): string {
  const base = homeDir ?? readRoveHomeDirEnv() ?? homedir()
  return join(base, ROVE_STATE_DIR_BASENAME, "mcp-token")
}

export function readMcpToken(homeDir?: string): string | null {
  const path = defaultMcpTokenPath(homeDir)
  if (!existsSync(path)) return null
  try {
    const saved = readFileSync(path, "utf8").trim()
    return TOKEN_PATTERN.test(saved) ? saved : null
  } catch {
    return null
  }
}

export function loadOrCreateMcpToken(homeDir?: string, rotate = false): string {
  const path = defaultMcpTokenPath(homeDir)
  if (!rotate) {
    const existing = readMcpToken(homeDir)
    if (existing) return existing
  }
  const token = randomBytes(32).toString("base64url")
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const tmp = `${path}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`
  writeFileSync(tmp, `${token}\n`, { mode: 0o600 })
  chmodSync(tmp, 0o600)
  renameSync(tmp, path)
  return token
}

export function mcpTokenMatches(expected: string, presented: string | null | undefined): boolean {
  if (!presented) return false
  const a = Buffer.from(expected)
  const b = Buffer.from(presented)
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}
