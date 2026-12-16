import { randomBytes } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import {
  OWNER_ONLY_DIR_MODE,
  OWNER_ONLY_FILE_MODE,
  tightenDirPermissionsSync,
  tightenFilePermissionsSync,
} from "../infra/owner-only.ts"

function mintToken(): string {
  return randomBytes(32).toString("base64url")
}

export function tightenTokenPermissions(file: string): void {
  tightenDirPermissionsSync(dirname(file))
  tightenFilePermissionsSync(file)
}

export function ensureWebToken(file: string): string {
  tightenTokenPermissions(file)
  if (existsSync(file)) {
    try {
      const existing = readFileSync(file, "utf8").trim()
      if (existing.length > 0) return existing
    } catch {}
  }
  const token = mintToken()
  mkdirSync(dirname(file), { recursive: true, mode: OWNER_ONLY_DIR_MODE })
  const staging = `${file}.${process.pid}.tmp`
  writeFileSync(staging, token, { encoding: "utf8", mode: OWNER_ONLY_FILE_MODE })
  renameSync(staging, file)
  tightenTokenPermissions(file)
  return token
}
