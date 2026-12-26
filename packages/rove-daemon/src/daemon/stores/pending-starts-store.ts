import { randomUUID } from "node:crypto"
import { readFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import type { ApiParams } from "@sma1lboy/rove-mod-sdk/contract"
import { ROVE_STATE_DIR_BASENAME, readRoveHomeDirEnv } from "../../compat-env.ts"
import { serialized, writeJsonAtomic } from "../infra/json-file.ts"
import { OWNER_ONLY_FILE_MODE } from "../infra/owner-only.ts"
import { salvageUnreadable } from "./store-salvage.ts"

export type PendingStartCreate =
  | { readonly via: "add"; readonly params: ApiParams }
  | {
      readonly via: "dir"
      readonly dir: string
      readonly project: boolean
      readonly vendor?: string
      readonly model?: string
      readonly effort?: string
    }

export interface PendingClone {
  readonly url: string
  readonly dir: string
}

export interface PendingStart {
  readonly id: string
  readonly at: string
  readonly prompt: string
  readonly title: string
  readonly repo: string
  readonly create: PendingStartCreate
  readonly createdAt: string
  readonly error?: string
  readonly launch?: true
  readonly sandbox?: string
  readonly clones?: readonly PendingClone[]
}

export type NewPendingStart = Omit<PendingStart, "id" | "createdAt" | "error" | "sandbox">

export interface ListedPendingStart extends PendingStart {
  readonly running: boolean
  readonly progress?: string
}

interface PendingStartsFile {
  readonly version: 1
  readonly starts: readonly PendingStart[]
}

export function defaultPendingStartsPath(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "pending-starts.json")
}

function isStart(value: unknown): value is PendingStart {
  if (!value || typeof value !== "object") return false
  const s = value as Partial<PendingStart>
  const via = (s.create as { via?: unknown } | undefined)?.via
  return (
    typeof s.id === "string" &&
    typeof s.at === "string" &&
    typeof s.prompt === "string" &&
    typeof s.repo === "string" &&
    (via === "add" || via === "dir")
  )
}

export class PendingStartsStore {
  private starts: PendingStart[] = []
  readonly running = new Set<string>()
  readonly progress = new Map<string, string>()
  readonly started = new Map<string, string>()
  readonly canceled = new Set<string>()
  readonly aborts = new Map<string, AbortController>()
  onAdd: () => void = () => {}

  constructor(private readonly path: string) {}

  async init(): Promise<void> {
    try {
      const parsed = JSON.parse(await readFile(this.path, "utf8")) as Partial<PendingStartsFile> | null
      if (!Array.isArray(parsed?.starts)) throw new Error("not a list of pending starts")
      this.starts = parsed.starts.filter(isStart)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") salvageUnreadable(this.path, "pending-starts-load", err)
    }
  }

  list(): readonly PendingStart[] {
    return [...this.starts].sort((a, b) => a.at.localeCompare(b.at))
  }

  listed(): readonly ListedPendingStart[] {
    return this.list().map((s) => {
      const line = this.progress.get(s.id)
      return { ...s, running: this.running.has(s.id), ...(line ? { progress: line } : {}) }
    })
  }

  get(id: string): PendingStart | undefined {
    return this.starts.find((s) => s.id === id)
  }

  due(nowMs: number): readonly PendingStart[] {
    return this.list().filter((s) => {
      if (s.error !== undefined || this.running.has(s.id)) return false
      const at = Date.parse(s.at)
      return !Number.isFinite(at) || at <= nowMs
    })
  }

  async add(input: NewPendingStart): Promise<PendingStart> {
    const start: PendingStart = { ...input, id: randomUUID(), createdAt: new Date().toISOString() }
    await this.write(() => [...this.starts, start])
    this.onAdd()
    return start
  }

  async retry(id: string): Promise<boolean> {
    const start = this.get(id)
    if (!start || start.error === undefined) return false
    const { error: _error, ...rest } = start
    await this.write(() => this.starts.map((s) => (s.id === id ? rest : s)))
    this.onAdd()
    return true
  }

  async keepSandbox(id: string, alias: string | undefined): Promise<void> {
    await this.write(() =>
      this.starts.map((s) => {
        if (s.id !== id) return s
        const { sandbox: _old, ...rest } = s
        return alias ? { ...rest, sandbox: alias } : rest
      }),
    )
  }

  async remove(id: string): Promise<boolean> {
    if (!this.starts.some((s) => s.id === id)) return false
    await this.write(() => this.starts.filter((s) => s.id !== id))
    return true
  }

  async fail(start: PendingStart, error: string): Promise<void> {
    const { sandbox: _gone, ...rest } = start
    await this.write(() => [...this.starts.filter((s) => s.id !== start.id), { ...rest, error }])
  }

  private write(next: () => PendingStart[]): Promise<void> {
    return serialized(this.path, async () => {
      this.starts = next()
      const body: PendingStartsFile = { version: 1, starts: this.starts }
      await writeJsonAtomic(this.path, body, { mode: OWNER_ONLY_FILE_MODE })
    })
  }
}
