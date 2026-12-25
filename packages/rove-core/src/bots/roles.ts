import { randomBytes } from "node:crypto"
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { botsDir } from "./store.ts"

export interface BotRole {
  readonly id: string
  readonly name: string
  readonly purpose: string
  readonly updatedAt: string
}

export const BOT_ROLE_MAX = 12

const rolesPath = (homeDir?: string): string => join(botsDir(homeDir), ".roles.json")

const PURPOSE_HEAD =
  /^##[ \t]+(What I am for|What I'm for|我是做什么的|我是干什么的|我负责什么|我的用途|用途|我管什么|我的职责|职责)[ \t]*$/im

export function soulPurpose(soul: string): { heading: string; text: string } | null {
  const head = PURPOSE_HEAD.exec(soul)
  if (!head) return null
  const rest = soul.slice(head.index + head[0].length)
  const next = rest.search(/^#{1,2}[ \t]/m)
  const text = (next < 0 ? rest : rest.slice(0, next)).trim()
  return text ? { heading: head[1] as string, text } : null
}

export function listRoles(homeDir?: string): BotRole[] {
  const path = rolesPath(homeDir)
  let text: string
  try {
    text = readFileSync(path, "utf8")
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return []
    throw new Error(`your saved roles could not be read (${path}); nothing was changed`)
  }
  const unreadable = new Error(`your saved roles file is damaged (${path}); nothing was changed`)
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw unreadable
  }
  if (!Array.isArray(raw)) throw unreadable
  return raw.map((row: Partial<BotRole> | null) => {
    if (
      !row ||
      typeof row.id !== "string" ||
      typeof row.name !== "string" ||
      typeof row.purpose !== "string" ||
      typeof row.updatedAt !== "string"
    )
      throw unreadable
    return { id: row.id, name: row.name, purpose: row.purpose, updatedAt: row.updatedAt }
  })
}

function writeRoles(roles: readonly BotRole[], homeDir?: string): void {
  mkdirSync(botsDir(homeDir), { recursive: true, mode: 0o700 })
  const path = rolesPath(homeDir)
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, `${JSON.stringify(roles, null, 2)}\n`, { mode: 0o600 })
  renameSync(tmp, path)
}

export function saveRole(input: { id?: string; name: string; purpose: string }, homeDir?: string): BotRole {
  const name = input.name.trim()
  const purpose = input.purpose.trim()
  if (!name) throw new Error("a role needs a name")
  if (!purpose) throw new Error("a role needs what the bot is for")
  const roles = listRoles(homeDir)
  if (input.id && !roles.some((row) => row.id === input.id))
    throw new Error("that role was removed; save it as a new one")
  if (roles.some((row) => row.id !== input.id && row.name.toLowerCase() === name.toLowerCase()))
    throw new Error(`you already have a role called "${name}"`)
  if (!input.id && roles.length >= BOT_ROLE_MAX) throw new Error(`you can keep ${BOT_ROLE_MAX} roles; remove one first`)
  const role = { id: input.id ?? randomBytes(4).toString("hex"), name, purpose, updatedAt: new Date().toISOString() }
  writeRoles(input.id ? roles.map((row) => (row.id === role.id ? role : row)) : [...roles, role], homeDir)
  return role
}

export function deleteRole(id: string, homeDir?: string): BotRole[] {
  const roles = listRoles(homeDir)
  const left = roles.filter((row) => row.id !== id)
  if (left.length !== roles.length) writeRoles(left, homeDir)
  return left
}
