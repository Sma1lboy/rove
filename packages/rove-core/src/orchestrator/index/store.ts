import { preRenameStateDir } from "@sma1lboy/rove-daemon/daemon/infra/pre-rename-runtime.ts"

import { mkdir, open, rename, unlink } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { acquireWithRetry, release } from "@sma1lboy/rove-core/orchestrator/index/lockfile.ts"
import {
  mergeTasksWithDisk,
  readDiskIndex,
  recoverIndexFromDisk,
} from "@sma1lboy/rove-core/orchestrator/index/store-codec.ts"
import { ROVE_STATE_DIR_BASENAME } from "@sma1lboy/rove-core/product.ts"
import { isHomeDir } from "@sma1lboy/rove-core/state/repos/project-eligibility.ts"
import { isRemoteRepoKey } from "@sma1lboy/rove-core/state/repos/remote-repos.ts"
import type { Task, TaskId, TaskIndex } from "@sma1lboy/rove-core/types/task.ts"
import { DEFAULT_TASK_VENDOR, toTaskId } from "@sma1lboy/rove-core/types/task.ts"
import { readRoveHomeDirEnv } from "@sma1lboy/rove-daemon/compat-env.ts"
import { ulid } from "./ulid.ts"

export interface TaskIndexStoreOptions {
  readonly homeDir?: string
}

export type TaskCreateInput = Omit<Task, "id" | "createdAt" | "updatedAt">

const CURRENT_VERSION = 3 as const

function ungroupHomeDir(task: Task): Task {
  if (task.kind !== "dir" || task.noProject || isRemoteRepoKey(task.repo) || !isHomeDir(task.repo)) return task
  return { ...task, repo: task.worktreePath, noProject: true }
}

export type TaskIndexListener = (snapshot: readonly Task[]) => void
export type TaskIndexUnsubscribe = () => void

export class TaskIndexStore {
  private readonly homeDir: string
  private readonly roveDir: string
  private readonly path: string
  private readonly legacyPath: string
  private readonly lockPath: string
  private cache: { version: typeof CURRENT_VERSION; tasks: Task[] } = { version: CURRENT_VERSION, tasks: [] }
  private loaded = false
  private listeners = new Set<TaskIndexListener>()
  private saveChain: Promise<void> = Promise.resolve()
  private readonly dirtyIds = new Set<string>()
  private readonly removedIds = new Map<string, string>()

  constructor(options: TaskIndexStoreOptions = {}) {
    this.homeDir = options.homeDir ?? readRoveHomeDirEnv() ?? homedir()
    this.roveDir = join(this.homeDir, ROVE_STATE_DIR_BASENAME)
    this.path = join(this.roveDir, "tasks.json")
    this.legacyPath = join(preRenameStateDir(this.homeDir), "tasks.json")
    this.lockPath = `${this.path}.lock`
  }

  subscribe(listener: TaskIndexListener): TaskIndexUnsubscribe {
    this.listeners.add(listener)
    if (this.loaded) {
      try {
        listener(this.cache.tasks.slice())
      } catch (err) {
        console.error("[rove TaskIndexStore] listener threw on subscribe:", err)
      }
    }
    return () => {
      this.listeners.delete(listener)
    }
  }

  get filePath(): string {
    return this.path
  }

  get stateDir(): string {
    return this.roveDir
  }

  async load(): Promise<TaskIndex> {
    this.dirtyIds.clear()
    this.removedIds.clear()
    this.cache = await recoverIndexFromDisk(this.path, this.legacyPath)
    this.loaded = true
    const before = this.cache.tasks
    this.cache.tasks = before.map(ungroupHomeDir)
    const homed = this.cache.tasks.filter((t, i) => t !== before[i])
    if (homed.length > 0) {
      for (const t of homed) this.dirtyIds.add(t.id)
      await this.save()
      console.error(`[rove] moved ${homed.length} home-directory session(s) to Ungrouped`)
    }
    this.notifyListeners()
    return this.snapshot()
  }

  async save(): Promise<void> {
    this.assertLoaded()
    const next = this.saveChain.then(() => this.doSave())
    this.saveChain = next.catch(() => {})
    return next
  }

  private async saveOrRollback(id: string, undo: () => boolean): Promise<void> {
    try {
      await this.save()
    } catch (err) {
      if (undo()) {
        this.dirtyIds.delete(id)
        this.notifyListeners()
      }
      throw err
    }
  }

  private async doSave(): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true })

    const dirty = new Set(this.dirtyIds)
    const removed = new Map(this.removedIds)

    const lockToken = await acquireWithRetry(this.lockPath)
    let cacheChanged = false
    try {
      const disk = await readDiskIndex(this.path, this.legacyPath)
      const merged = mergeTasksWithDisk(this.cache.tasks, disk.tasks, dirty, removed, disk.removed)
      const payload: TaskIndex = {
        version: CURRENT_VERSION,
        tasks: merged.tasks,
        ...(merged.removed.length > 0 ? { removed: merged.removed } : {}),
      }
      const json = `${JSON.stringify(payload)}\n`

      const tmpPath = `${this.path}.${process.pid}.${ulid()}.tmp`
      try {
        const handle = await open(tmpPath, "w", 0o600)
        try {
          await handle.writeFile(json, "utf8")
          await handle.sync()
        } finally {
          await handle.close()
        }
        await rename(tmpPath, this.path)
      } catch (err) {
        await unlink(tmpPath).catch(() => {})
        throw err
      }

      for (const id of dirty) this.dirtyIds.delete(id)
      for (const id of removed.keys()) this.removedIds.delete(id)

      const present = new Set(this.cache.tasks.map((t) => t.id))
      for (const task of merged.tasks) {
        if (present.has(task.id)) continue
        this.cache.tasks.push(task)
        cacheChanged = true
      }

      const tombstoned = new Set(merged.removed.map((t) => t.id))
      if (tombstoned.size > 0) {
        for (let i = this.cache.tasks.length - 1; i >= 0; i--) {
          const entry = this.cache.tasks[i]
          if (!entry || !tombstoned.has(entry.id)) continue
          this.cache.tasks.splice(i, 1)
          cacheChanged = true
        }
      }
    } finally {
      await release(this.lockPath, lockToken).catch((err) => {
        console.error("[rove TaskIndexStore] index lock release failed:", err)
      })
    }
    if (cacheChanged) this.notifyListeners()
  }

  get(id: TaskId | string): Task | undefined {
    this.assertLoaded()
    return this.cache.tasks.find((t) => t.id === id)
  }

  list(): Task[] {
    this.assertLoaded()
    return this.cache.tasks.slice()
  }

  async create(partial: TaskCreateInput): Promise<Task> {
    this.assertLoaded()
    const now = new Date().toISOString()
    const task: Task = ungroupHomeDir({
      vendor: partial.vendor ?? DEFAULT_TASK_VENDOR,
      ...partial,
      id: toTaskId(ulid()),
      createdAt: now,
      updatedAt: now,
    })
    this.cache.tasks.push(task)
    this.dirtyIds.add(task.id)
    await this.saveOrRollback(task.id, () => {
      const at = this.cache.tasks.indexOf(task)
      if (at < 0) return false
      this.cache.tasks.splice(at, 1)
      return true
    })
    this.notifyListeners()
    return task
  }

  async update(id: TaskId | string, patch: Partial<Task>): Promise<Task> {
    this.assertLoaded()
    const idx = this.cache.tasks.findIndex((t) => t.id === id)
    if (idx < 0) throw new Error(`task not found: ${id}`)
    const existing = this.cache.tasks[idx]
    if (!existing) throw new Error(`task not found: ${id}`)

    const { id: _id, createdAt: _createdAt, ...mutable } = patch
    void _id
    void _createdAt

    const next: Task = ungroupHomeDir({
      ...existing,
      ...mutable,
      id: existing.id,
      createdAt: existing.createdAt,
      updatedAt: new Date().toISOString(),
    })
    this.cache.tasks[idx] = next
    this.dirtyIds.add(String(id))
    await this.saveOrRollback(String(id), () => {
      const at = this.cache.tasks.indexOf(next)
      if (at < 0) return false
      this.cache.tasks[at] = existing
      return true
    })
    this.notifyListeners()
    return next
  }

  async move(id: TaskId | string, delta: -1 | 1, withinIds?: readonly string[]): Promise<Task> {
    this.assertLoaded()
    const task = this.cache.tasks.find((t) => t.id === id)
    if (!task) throw new Error(`task not found: ${id}`)
    const ids = withinIds?.length ? withinIds : this.cache.tasks.map((t) => t.id)
    const pos = ids.indexOf(String(id))
    if (pos < 0) throw new Error(`task not movable in current group: ${id}`)
    const targetId = ids[pos + delta]
    if (!targetId) return task

    const fromIdx = this.cache.tasks.findIndex((t) => t.id === id)
    const toIdx = this.cache.tasks.findIndex((t) => t.id === targetId)
    if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return task

    const [moved] = this.cache.tasks.splice(fromIdx, 1)
    if (!moved) return task
    const adjustedToIdx = fromIdx < toIdx ? toIdx - 1 : toIdx
    const insertAt = delta > 0 ? adjustedToIdx + 1 : adjustedToIdx
    const next: Task = { ...moved, updatedAt: new Date().toISOString() }
    this.cache.tasks.splice(insertAt, 0, next)
    this.dirtyIds.add(String(id))
    await this.saveOrRollback(String(id), () => {
      const at = this.cache.tasks.indexOf(next)
      if (at < 0) return false
      this.cache.tasks.splice(at, 1)
      this.cache.tasks.splice(Math.min(fromIdx, this.cache.tasks.length), 0, moved)
      return true
    })
    this.notifyListeners()
    return next
  }

  async moveToFront(id: TaskId | string, withinIds: readonly string[]): Promise<Task> {
    this.assertLoaded()
    const task = this.cache.tasks.find((t) => t.id === id)
    if (!task) throw new Error(`task not found: ${id}`)
    if (!withinIds.includes(String(id))) throw new Error(`task not movable in current group: ${id}`)
    if (withinIds[0] === String(id)) return task

    const fromIdx = this.cache.tasks.indexOf(task)
    const toIdx = this.cache.tasks.findIndex((t) => t.id === withinIds[0])
    const next: Task = { ...task, updatedAt: new Date().toISOString() }
    this.cache.tasks.splice(fromIdx, 1)
    this.cache.tasks.splice(toIdx, 0, next)
    this.dirtyIds.add(String(id))
    await this.saveOrRollback(String(id), () => {
      const at = this.cache.tasks.indexOf(next)
      if (at < 0) return false
      this.cache.tasks.splice(at, 1)
      this.cache.tasks.splice(Math.min(fromIdx, this.cache.tasks.length), 0, task)
      return true
    })
    this.notifyListeners()
    return next
  }

  async moveBlock(ids: readonly string[], anchorId: string, side: "before" | "after"): Promise<void> {
    this.assertLoaded()
    const lifted = new Set(ids)
    if (lifted.has(anchorId)) throw new Error(`cannot move a block beside itself: ${anchorId}`)
    const prior = this.cache.tasks.slice()
    const block = prior.filter((t) => lifted.has(t.id))
    const rest = prior.filter((t) => !lifted.has(t.id))
    const anchor = rest.findIndex((t) => t.id === anchorId)
    if (anchor < 0) throw new Error(`task not found: ${anchorId}`)
    if (block.length === 0) return
    const at = side === "after" ? anchor + 1 : anchor
    const next = [...rest.slice(0, at), ...block, ...rest.slice(at)]
    this.cache.tasks.splice(0, this.cache.tasks.length, ...next)
    try {
      await this.save()
    } catch (err) {
      if (this.cache.tasks.length === next.length && this.cache.tasks.every((t, i) => t === next[i])) {
        this.cache.tasks.splice(0, this.cache.tasks.length, ...prior)
        this.notifyListeners()
      }
      throw err
    }
    this.notifyListeners()
  }

  async remove(id: TaskId | string): Promise<boolean> {
    this.assertLoaded()
    const idx = this.cache.tasks.findIndex((t) => t.id === id)
    const removed = this.cache.tasks[idx]
    if (idx < 0 || !removed) return false
    this.cache.tasks.splice(idx, 1)
    this.dirtyIds.delete(String(id))
    this.removedIds.set(String(id), new Date().toISOString())
    await this.saveOrRollback(String(id), () => {
      if (this.cache.tasks.some((t) => t.id === removed.id)) return false
      this.removedIds.delete(String(id))
      this.cache.tasks.splice(Math.min(idx, this.cache.tasks.length), 0, removed)
      return true
    })
    this.notifyListeners()
    return true
  }

  async _unlinkForTests(): Promise<void> {
    try {
      await unlink(this.path)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err
    }
    this.cache = { version: CURRENT_VERSION, tasks: [] }
    this.loaded = false
    this.dirtyIds.clear()
    this.removedIds.clear()
  }

  private assertLoaded(): void {
    if (!this.loaded) {
      throw new Error("TaskIndexStore: call load() before any other method")
    }
  }

  private snapshot(): TaskIndex {
    return {
      version: CURRENT_VERSION,
      tasks: this.cache.tasks.slice(),
    }
  }

  private notifyListeners(): void {
    if (this.listeners.size === 0) return
    const snapshot = this.cache.tasks.slice()
    for (const listener of this.listeners) {
      try {
        listener(snapshot)
      } catch (err) {
        console.error("[rove TaskIndexStore] listener threw on notify:", err)
      }
    }
  }
}
