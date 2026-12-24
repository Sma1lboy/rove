import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { kvStatePath } from "../env.ts"
import { acquireSync, releaseSync } from "../orchestrator/index/lockfile.ts"

let corruptWarned = false
let readOnly = false

export type StateSnapshot = Record<string, unknown>

export function nonEmptyStrings(raw: unknown): readonly string[] {
  if (!Array.isArray(raw)) return []
  return raw.filter((s): s is string => typeof s === "string" && s.trim().length > 0)
}

export function readSavedRepos(state: StateSnapshot): readonly string[] {
  const raw = state.savedRepos
  if (!Array.isArray(raw)) return []
  return raw.filter((entry): entry is string => typeof entry === "string")
}

let cached: { readonly stamp: string; readonly state: StateSnapshot } | null = null

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const child of Object.values(value)) deepFreeze(child)
  }
  return value
}

export function loadStateFile(): StateSnapshot {
  const path = kvStatePath()
  const st = statSync(path, { bigint: true, throwIfNoEntry: false })
  const stamp = st ? `${path}\0${st.ino}\0${st.mtimeNs}\0${st.size}` : null
  if (stamp !== null && cached?.stamp === stamp) return cached.state
  const state = deepFreeze(readStateFile(false))
  cached = stamp === null || readOnly ? null : { stamp, state }
  return state
}

function readStateFile(ownsLock: boolean): StateSnapshot {
  const path = kvStatePath()
  let text: string
  try {
    text = readFileSync(path, "utf8")
  } catch {
    return {}
  }
  try {
    const parsed = JSON.parse(text) as unknown
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as StateSnapshot
    }
  } catch {}
  if (readOnly) return {}
  if (!ownsLock) {
    const lockPath = `${path}.lock`
    let token: string
    try {
      token = acquireSync(lockPath, 0)
    } catch {
      return {}
    }
    try {
      return readStateFile(true)
    } finally {
      releaseSync(lockPath, token)
    }
  }
  try {
    renameSync(path, `${path}.corrupt-${Date.now()}`)
    if (!corruptWarned) {
      corruptWarned = true
      console.error(`[rove] ${path} is corrupted; backed up and starting fresh.`)
    }
  } catch {}
  return {}
}

export async function withoutStateRepair<T>(read: () => Promise<T>): Promise<T> {
  readOnly = true
  try {
    return await read()
  } finally {
    readOnly = false
  }
}

export function readStateFileStrict(): StateSnapshot {
  const path = kvStatePath()
  let text: string
  try {
    text = readFileSync(path, "utf8")
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return {}
    throw err
  }
  const parsed = JSON.parse(text) as unknown
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${path} is not a JSON object`)
  }
  return parsed as StateSnapshot
}

function writeStateFile(state: StateSnapshot): void {
  const path = kvStatePath()
  mkdirSync(dirname(path), { recursive: true })
  const nonce = Math.random().toString(36).slice(2)
  const tmp = `${path}.${process.pid}.${nonce}.tmp`
  cached = null
  writeFileSync(tmp, JSON.stringify(state), { encoding: "utf8", mode: 0o600 })
  renameSync(tmp, path)
}

export function updateStateFile(
  mutate: (state: StateSnapshot) => boolean | undefined,
  readMode: "recover" | "strict" = "recover",
): StateSnapshot {
  const lockPath = `${kvStatePath()}.lock`
  const token = acquireSync(lockPath)
  try {
    const state = readMode === "strict" ? readStateFileStrict() : readStateFile(true)
    const shouldWrite = mutate(state)
    if (shouldWrite !== false) writeStateFile(state)
    return state
  } finally {
    releaseSync(lockPath, token)
  }
}

export function patchStateFile(patch: StateSnapshot, readMode: "recover" | "strict" = "recover"): StateSnapshot {
  return updateStateFile((state) => {
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) delete state[key]
      else state[key] = value
    }
    return undefined
  }, readMode)
}

export function getPersistedBool(key: string, defaultValue: boolean): boolean {
  const value = loadStateFile()[key]
  return typeof value === "boolean" ? value : defaultValue
}

export function setPersistedBool(key: string, value: boolean): void {
  patchStateFile({ [key]: value })
}

export function replaceStateFile(snapshot: StateSnapshot): void {
  updateStateFile((state) => {
    for (const key of Object.keys(state)) delete state[key]
    Object.assign(state, snapshot)
    return undefined
  })
}
