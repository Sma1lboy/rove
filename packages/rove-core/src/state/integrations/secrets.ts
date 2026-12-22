import { mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import { secretsPath } from "../../env.ts"
import { isObject } from "../../lib/pure/is-object.ts"
import { acquireSync, releaseSync } from "../../orchestrator/index/lockfile.ts"

const HINT_TAIL = 4

function readStored(path: string): Record<string, unknown> | "corrupt" {
  let raw: string
  try {
    raw = readFileSync(path, "utf8")
  } catch {
    return {}
  }
  try {
    const parsed: unknown = JSON.parse(raw)
    if (isObject(parsed)) {
      return parsed as Record<string, unknown>
    }
  } catch {}
  return "corrupt"
}

function readAll(): Record<string, string> {
  const stored = readStored(secretsPath())
  if (stored === "corrupt") return {}
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(stored)) if (typeof v === "string") out[k] = v
  return out
}

function stagingPath(path: string): string {
  return `${path}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
}

function sweepStagingFiles(path: string): void {
  const dir = dirname(path)
  const prefix = `${basename(path)}.`
  let entries: string[]
  try {
    entries = readdirSync(dir)
  } catch {
    return
  }
  for (const entry of entries) {
    if (!entry.startsWith(prefix) || !entry.endsWith(".tmp")) continue
    try {
      unlinkSync(join(dir, entry))
    } catch {}
  }
}

function transact(mutate: (secrets: Record<string, unknown>) => void): void {
  const path = secretsPath()
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const lockPath = `${path}.lock`
  const token = acquireSync(lockPath)
  try {
    sweepStagingFiles(path)
    let secrets = readStored(path)
    if (secrets === "corrupt") {
      renameSync(path, `${path}.corrupt-${Date.now()}`)
      secrets = {}
    }
    mutate(secrets)
    if (Object.keys(secrets).length === 0) {
      try {
        unlinkSync(path)
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") throw err
      }
      return
    }
    const tmp = stagingPath(path)
    writeFileSync(tmp, JSON.stringify(secrets), { encoding: "utf8", mode: 0o600 })
    renameSync(tmp, path)
  } finally {
    releaseSync(lockPath, token)
  }
}

export function readSecret(name: string): string | undefined {
  const v = readAll()[name]
  return v?.trim() ? v.trim() : undefined
}

export function resolveSecret(name: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  return env[name]?.trim() || readSecret(name)
}

export type SecretSource = "env" | "file" | "none"

export interface SecretStatus {
  readonly source: SecretSource
  readonly hint: string
}

export function secretStatus(name: string, env: NodeJS.ProcessEnv = process.env): SecretStatus {
  const stored = readAll()[name]?.trim()
  const hint = stored ? secretHint(stored) : ""
  if (env[name]?.trim()) return { source: "env", hint }
  return { source: stored ? "file" : "none", hint }
}

export function secretHint(value: string): string {
  const v = value.trim()
  return v.length <= HINT_TAIL ? "…" : `…${v.slice(-HINT_TAIL)}`
}

export function writeSecret(name: string, value: string): void {
  transact((secrets) => {
    const v = value.trim()
    if (v) secrets[name] = v
    else delete secrets[name]
  })
}
