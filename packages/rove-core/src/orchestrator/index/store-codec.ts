import { existsSync } from "node:fs"
import { copyFile, readFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { LockfileError, acquire } from "@sma1lboy/rove-core/orchestrator/index/lockfile.ts"
import type { Task, TaskTombstone } from "@sma1lboy/rove-core/types/task.ts"
import { logClient } from "@sma1lboy/rove-daemon/client/client-log"
import { defaultClientLogPath } from "@sma1lboy/rove-daemon/daemon/paths"
import { DAEMON_MIGRATION_MARKER } from "../../state/layout-migration.ts"
import { coerceTask } from "./store-codec-rows.ts"

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const LOCK_RETRY_DELAY_MS = 25
const LOCK_MAX_WAIT_MS = 5_000

export async function acquireWithRetry(lockPath: string): Promise<string> {
  const deadline = Date.now() + LOCK_MAX_WAIT_MS
  for (;;) {
    try {
      return await acquire(lockPath)
    } catch (err) {
      if (!(err instanceof LockfileError) || Date.now() >= deadline) throw err
      await sleep(LOCK_RETRY_DELAY_MS)
    }
  }
}

const CURRENT_VERSION = 3 as const

async function backupCorruptManifest(path: string, now: () => Date = () => new Date()): Promise<string | null> {
  const backupPath = `${path}.corrupt-${now().toISOString().replaceAll(":", "-")}`
  try {
    await copyFile(path, backupPath)
    return backupPath
  } catch {
    return null
  }
}

const SUPPORTED_VERSIONS: ReadonlySet<unknown> = new Set([1, 2, 3])

function warnManifestRecovery(message: string, manifestPath?: string): void {
  console.warn(message)
  logClient("tasks-index", message, manifestPath ? defaultClientLogPath(dirname(dirname(manifestPath))) : undefined)
}

async function recoverUnsupportedVersion(parsed: unknown, sourcePath: string): Promise<boolean> {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false
  const version = (parsed as { version?: unknown }).version
  if (version === undefined || SUPPORTED_VERSIONS.has(version)) return false
  const backup = await backupCorruptManifest(sourcePath)
  warnManifestRecovery(
    `[rove] tasks.json at ${sourcePath} has unsupported version=${String(version)}; recovering with empty index.${
      backup ? ` Original bytes backed up to ${backup}.` : " Backup copy failed; the stale file is left in place."
    }`,
    sourcePath,
  )
  return true
}

export function normalizeIndex(parsed: unknown, source: string): { version: typeof CURRENT_VERSION; tasks: Task[] } {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    warnManifestRecovery(`[rove] tasks.json at ${source} is not an object; recovering with empty index.`, source)
    return { version: CURRENT_VERSION, tasks: [] }
  }

  const obj = parsed as { version?: unknown; tasks?: unknown }
  const version = obj.version
  if (version !== undefined && !SUPPORTED_VERSIONS.has(version)) {
    warnManifestRecovery(
      `[rove] tasks.json at ${source} has unsupported version=${String(version)}; recovering with empty index.`,
      source,
    )
    return { version: CURRENT_VERSION, tasks: [] }
  }

  const rawTasks = Array.isArray(obj.tasks) ? obj.tasks : []
  const tasks: Task[] = []
  for (const entry of rawTasks) {
    const task = coerceTask(entry)
    if (task) tasks.push(task)
    else {
      console.warn(`[rove] dropping malformed task entry from ${source}: ${JSON.stringify(entry)}`)
    }
  }
  return { version: CURRENT_VERSION, tasks }
}

const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000

export function readableLegacyIndexPath(canonicalPath: string, legacyPath: string): string | undefined {
  return existsSync(join(dirname(canonicalPath), DAEMON_MIGRATION_MARKER)) ? undefined : legacyPath
}

export async function readDiskIndex(
  path: string,
  legacyPath: string,
): Promise<{ tasks: Task[]; removed: TaskTombstone[] }> {
  let raw: string
  let sourcePath = path
  try {
    raw = await readFile(sourcePath, "utf8")
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err
    const legacy = readableLegacyIndexPath(path, legacyPath)
    if (!legacy) return { tasks: [], removed: [] }
    sourcePath = legacy
    try {
      raw = await readFile(sourcePath, "utf8")
    } catch (legacyErr) {
      if ((legacyErr as NodeJS.ErrnoException).code === "ENOENT") return { tasks: [], removed: [] }
      throw legacyErr
    }
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    await backupCorruptManifest(sourcePath)
    return { tasks: [], removed: [] }
  }
  if (await recoverUnsupportedVersion(parsed, sourcePath)) return { tasks: [], removed: [] }
  return { tasks: normalizeIndex(parsed, sourcePath).tasks, removed: coerceTombstones(parsed) }
}

function coerceTombstones(parsed: unknown): TaskTombstone[] {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return []
  const raw = (parsed as { removed?: unknown }).removed
  if (!Array.isArray(raw)) return []
  const out: TaskTombstone[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue
    const v = entry as Record<string, unknown>
    if (typeof v.id === "string" && v.id.length > 0 && typeof v.at === "string") out.push({ id: v.id, at: v.at })
  }
  return out
}

export function mergeTasksWithDisk(
  cacheTasks: readonly Task[],
  diskTasks: Task[],
  dirty: ReadonlySet<string>,
  removed: ReadonlyMap<string, string>,
  diskRemoved: readonly TaskTombstone[] = [],
  now: number = Date.now(),
): { tasks: Task[]; removed: TaskTombstone[] } {
  const tombstones = new Map<string, string>()
  for (const t of diskRemoved) {
    const at = Date.parse(t.at)
    if (!Number.isFinite(at) || now - at > TOMBSTONE_TTL_MS) continue
    tombstones.set(t.id, t.at)
  }
  for (const [id, at] of removed) tombstones.set(id, at)

  const diskById = new Map(diskTasks.map((t) => [t.id, t] as const))
  const result: Task[] = []
  const included = new Set<string>()

  for (const task of cacheTasks) {
    if (tombstones.has(task.id)) continue
    if (dirty.has(task.id)) {
      result.push(task)
    } else {
      const onDisk = diskById.get(task.id)
      if (onDisk === undefined) continue
      result.push(onDisk)
    }
    included.add(task.id)
  }

  for (const task of diskTasks) {
    if (included.has(task.id) || tombstones.has(task.id)) continue
    result.push(task)
    included.add(task.id)
  }

  return { tasks: result, removed: [...tombstones].map(([id, at]) => ({ id, at })) }
}

export async function recoverIndexFromDisk(
  path: string,
  legacyPath: string,
): Promise<{ version: typeof CURRENT_VERSION; tasks: Task[] }> {
  let raw: string
  let sourcePath = path
  try {
    raw = await readFile(path, "utf8")
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    if (code !== "ENOENT") throw err
    const legacy = readableLegacyIndexPath(path, legacyPath)
    let legacyRaw: string | undefined
    if (legacy) {
      try {
        legacyRaw = await readFile(legacy, "utf8")
        sourcePath = legacy
      } catch (legacyErr) {
        if ((legacyErr as NodeJS.ErrnoException).code !== "ENOENT") throw legacyErr
      }
    }
    if (legacyRaw === undefined) {
      return { version: CURRENT_VERSION, tasks: [] }
    }
    raw = legacyRaw
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (err) {
    const backup = await backupCorruptManifest(sourcePath)
    warnManifestRecovery(
      `[rove] tasks.json at ${sourcePath} is corrupted (${(err as Error).message}); recovering with empty index.${
        backup ? ` Original bytes backed up to ${backup}.` : " Backup copy failed; the stale file is left in place."
      }`,
      sourcePath,
    )
    return { version: CURRENT_VERSION, tasks: [] }
  }

  if (await recoverUnsupportedVersion(parsed, sourcePath)) {
    return { version: CURRENT_VERSION, tasks: [] }
  }

  return normalizeIndex(parsed, sourcePath)
}
