import { readFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { ROVE_STATE_DIR_BASENAME, readRoveHomeDirEnv } from "../../compat-env.ts"
import { serialized, writeJsonAtomic } from "../infra/json-file.ts"
import { resolveRepoRoot } from "../worktree/repo-key.ts"

export const NOTES_RETENTION_CAP = 50

export interface FieldNote {
  readonly id: number
  readonly at: string
  readonly text: string
  readonly taskId: string
  readonly author: string
}

interface RepoNoteRecord {
  repoRoot: string
  notes: FieldNote[]
}

interface NotesStoreFile {
  version: 1
  repos: Record<string, RepoNoteRecord>
}

export function defaultNotesStorePath(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "notes.json")
}

function normalizeNote(entry: unknown): FieldNote | null {
  if (entry === null || typeof entry !== "object" || Array.isArray(entry)) return null
  const raw = entry as Record<string, unknown>
  if (typeof raw.text !== "string" || raw.text.length === 0) return null
  return {
    id: typeof raw.id === "number" && Number.isSafeInteger(raw.id) && raw.id > 0 ? raw.id : 0,
    at: typeof raw.at === "string" ? raw.at : "",
    text: raw.text,
    taskId: typeof raw.taskId === "string" ? raw.taskId : "",
    author: typeof raw.author === "string" ? raw.author : "",
  }
}

async function resolveRepo(raw: string): Promise<{ repoRoot: string; repoKey: string }> {
  const { repoRoot, repoKey } = await resolveRepoRoot(raw)
  if (!repoRoot) throw new Error("repoRoot is not a git repository")
  return { repoRoot, repoKey }
}

function withIds(notes: FieldNote[]): FieldNote[] {
  let next = notes.reduce((max, n) => (n.id > max ? n.id : max), 0) + 1
  for (let i = notes.length - 1; i >= 0; i--) {
    const note = notes[i]
    if (note && note.id === 0) notes[i] = { ...note, id: next++ }
  }
  return notes
}

async function readStore(path: string): Promise<NotesStoreFile> {
  try {
    const raw = JSON.parse(await readFile(path, "utf8")) as Partial<NotesStoreFile>
    const repos: Record<string, RepoNoteRecord> = {}
    if (raw.repos && typeof raw.repos === "object") {
      for (const [key, value] of Object.entries(raw.repos)) {
        if (!value || typeof value !== "object") continue
        const record = value as Partial<RepoNoteRecord>
        repos[key] = {
          repoRoot: typeof record.repoRoot === "string" ? record.repoRoot : "",
          notes: withIds(
            Array.isArray(record.notes)
              ? record.notes.map(normalizeNote).filter((n): n is FieldNote => n !== null)
              : [],
          ),
        }
      }
    }
    return { version: 1, repos }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, repos: {} }
    throw err
  }
}

export class NotesStore {
  constructor(private readonly path = defaultNotesStorePath()) {}

  async list(repo: string): Promise<readonly FieldNote[]> {
    const { repoKey } = await resolveRepo(repo)
    return serialized(this.path, async () => (await readStore(this.path)).repos[repoKey]?.notes ?? [])
  }

  async append(repo: string, note: Omit<FieldNote, "id">): Promise<FieldNote> {
    const { repoRoot, repoKey } = await resolveRepo(repo)
    return serialized(this.path, async () => {
      const store = await readStore(this.path)
      const record = store.repos[repoKey] ?? { repoRoot, notes: [] }
      const id = record.notes.reduce((max, n) => (n.id > max ? n.id : max), 0) + 1
      const stored: FieldNote = { ...note, id }
      record.repoRoot = repoRoot
      record.notes = [stored, ...record.notes].slice(0, NOTES_RETENTION_CAP)
      store.repos[repoKey] = record
      await writeJsonAtomic(this.path, store)
      return stored
    })
  }

  async remove(repo: string, id: number): Promise<boolean> {
    const { repoKey } = await resolveRepo(repo)
    return serialized(this.path, async () => {
      const store = await readStore(this.path)
      const record = store.repos[repoKey]
      if (!record) return false
      const next = record.notes.filter((n) => n.id !== id)
      if (next.length === record.notes.length) return false
      record.notes = next
      store.repos[repoKey] = record
      await writeJsonAtomic(this.path, store)
      return true
    })
  }
}
