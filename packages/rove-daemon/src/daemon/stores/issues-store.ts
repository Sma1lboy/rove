import { readFile } from "node:fs/promises"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import { ROVE_STATE_DIR_BASENAME, readRoveHomeDirEnv } from "../../compat-env.ts"
import { logDaemonError } from "../infra/crash-log.ts"
import { serialized, writeJsonAtomic } from "../infra/json-file.ts"
import { gitTopLevel, resolveRepoRoot } from "../worktree/repo-key.ts"

export type IssueStatus = "open" | "doing" | "hold" | "done"

export const ISSUE_STATUSES: readonly IssueStatus[] = ["open", "doing", "hold", "done"]

const ISSUE_NOT_FOUND_CODE = "ISSUE_NOT_FOUND"

const ISSUE_STORE_UNREADABLE_CODE = "ISSUE_STORE_UNREADABLE"

export interface Issue {
  id: number
  title: string
  status: IssueStatus
  created: string
  body: string
  taskId?: string
  due?: string
}

export interface RepoIssues {
  repoRoot: string
  exists: boolean
  nextId: number
  issues: Issue[]
  skipped: number
}

interface RepoIssueRecord {
  repoRoot: string
  nextId: number
  issues: Issue[]
  unusable: readonly unknown[]
  unreadable?: { readonly raw: unknown }
}

interface IssuesStoreFile {
  version: 1
  repos: Record<string, RepoIssueRecord>
}

type IssueOp =
  | { type: "create"; title?: unknown; body?: unknown; due?: unknown }
  | { type: "setStatus"; id?: unknown; status?: unknown }
  | { type: "update"; id?: unknown; title?: unknown; body?: unknown; taskId?: unknown; due?: unknown }
  | { type: "link"; id?: unknown; taskId?: unknown }
  | { type: "unlink"; id?: unknown }
  | { type: "delete"; id?: unknown }

function isGitNotRepositoryError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err)
  return message.includes("not a git repository")
}

export function defaultIssuesStorePath(homeDir = readRoveHomeDirEnv() ?? homedir()): string {
  return join(homeDir, ROVE_STATE_DIR_BASENAME, "issues.json")
}

function isValidStatus(value: unknown): value is IssueStatus {
  return typeof value === "string" && (ISSUE_STATUSES as readonly string[]).includes(value)
}

export function isIssueDueDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

function readDue(value: unknown, clearable: boolean): string | null | undefined {
  if (value === undefined || (clearable && value === null)) return value
  if (!isIssueDueDate(value)) {
    throw new Error(`due must be a calendar date as YYYY-MM-DD${clearable ? ", or null to clear it" : ""}`)
  }
  return value
}

function normalizeIssue(entry: unknown): Issue | null {
  if (entry === null || typeof entry !== "object" || Array.isArray(entry)) return null
  const raw = entry as Record<string, unknown>
  if (typeof raw.id !== "number") return null
  return {
    id: raw.id,
    title: typeof raw.title === "string" ? raw.title : "(untitled)",
    status: isValidStatus(raw.status) ? raw.status : "open",
    created: typeof raw.created === "string" ? raw.created : "",
    body: typeof raw.body === "string" ? raw.body : "",
    taskId: typeof raw.taskId === "string" ? raw.taskId : undefined,
    ...(isIssueDueDate(raw.due) ? { due: raw.due } : {}),
  }
}

interface StoreRead {
  readonly file: IssuesStoreFile
  readonly skipped: ReadonlyMap<string, number>
}

function emptyStore(): IssuesStoreFile {
  return { version: 1, repos: {} }
}

function nextIdFallback(entries: readonly unknown[]): number {
  let max = 0
  for (const entry of entries) {
    const id = Number((entry as { id?: unknown } | null | undefined)?.id)
    if (Number.isFinite(id) && id > max) max = Math.trunc(id)
  }
  return max + 1
}

export function issuesToday(): string {
  const pinned = process.env.ROVE_ISSUES_TODAY
  if (pinned && /^\d{4}-\d{2}-\d{2}$/.test(pinned)) return pinned
  const d = new Date()
  const mm = String(d.getMonth() + 1).padStart(2, "0")
  const dd = String(d.getDate()).padStart(2, "0")
  return `${d.getFullYear()}-${mm}-${dd}`
}

const NOT_A_REPO = "repoRoot is not a git repository"

async function resolveRepo(raw: unknown): Promise<{ repoRoot: string; repoKey: string }> {
  if (typeof raw !== "string" || raw.length === 0) throw new Error("repoRoot is required")
  try {
    const { repoRoot, repoKey } = await resolveRepoRoot(raw)
    return { repoRoot: repoRoot ?? (await gitTopLevel(resolve(raw))), repoKey }
  } catch (err) {
    if (isGitNotRepositoryError(err)) throw new Error(NOT_A_REPO)
    throw err
  }
}

function unreadableCount(raw: unknown): number {
  if (raw !== null && typeof raw === "object" && !Array.isArray(raw)) return Math.max(1, Object.keys(raw).length)
  return 1
}

function readRecord(value: object): { record: RepoIssueRecord; dropped: number } {
  const record = value as Partial<RepoIssueRecord> & { issues?: unknown }
  const base = {
    repoRoot: typeof record.repoRoot === "string" ? record.repoRoot : "",
    nextId: typeof record.nextId === "number" ? record.nextId : 1,
  }
  if (record.issues !== undefined && !Array.isArray(record.issues)) {
    return {
      record: { ...base, issues: [], unusable: [], unreadable: { raw: value } },
      dropped: unreadableCount(record.issues),
    }
  }
  const entries: readonly unknown[] = Array.isArray(record.issues) ? record.issues : []
  const issues = entries.map(normalizeIssue).filter((issue): issue is Issue => issue !== null)
  const unusable = entries.filter((entry) => normalizeIssue(entry) === null)
  return {
    record: {
      repoRoot: base.repoRoot,
      nextId: typeof record.nextId === "number" ? record.nextId : nextIdFallback(entries),
      issues,
      unusable,
    },
    dropped: unusable.length,
  }
}

async function readStore(path: string): Promise<StoreRead> {
  try {
    const raw = JSON.parse(await readFile(path, "utf8")) as Partial<IssuesStoreFile>
    const repos: Record<string, RepoIssueRecord> = {}
    const skipped = new Map<string, number>()
    if (raw.repos && typeof raw.repos === "object") {
      for (const [key, value] of Object.entries(raw.repos)) {
        if (!value || typeof value !== "object") continue
        const { record, dropped } = readRecord(value)
        if (dropped > 0) {
          skipped.set(key, dropped)
          const why = record.unreadable ? '"issues" is not an array' : "id is not a number"
          logDaemonError(
            "issues-store-read",
            new Error(`${key}: dropped ${dropped} unreadable issue entr${dropped === 1 ? "y" : "ies"} (${why})`),
          )
        }
        repos[key] = record
      }
    }
    return { file: { version: 1, repos }, skipped }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return { file: emptyStore(), skipped: new Map() }
    throw new Error(`${path}: ${err instanceof Error ? err.message : String(err)}`)
  }
}

function serializeRecord(record: RepoIssueRecord): unknown {
  if (record.unreadable) return record.unreadable.raw
  return { repoRoot: record.repoRoot, nextId: record.nextId, issues: [...record.issues, ...record.unusable] }
}

async function writeStore(path: string, store: IssuesStoreFile): Promise<void> {
  const repos: Record<string, unknown> = {}
  for (const [key, record] of Object.entries(store.repos)) repos[key] = serializeRecord(record)
  await writeJsonAtomic(path, { version: store.version, repos })
}

function response(repoRoot: string, record: RepoIssueRecord | null, skipped = 0): RepoIssues {
  return {
    repoRoot,
    exists: record !== null,
    nextId: record?.nextId ?? 1,
    issues: record?.issues ?? [],
    skipped,
  }
}

export class IssuesStore {
  constructor(private readonly path = defaultIssuesStorePath()) {}

  async list(repo: unknown): Promise<RepoIssues> {
    const { repoRoot, repoKey } = await resolveRepo(repo)
    return serialized(this.path, async () => {
      const { file: store, skipped } = await readStore(this.path)
      const record = store.repos[repoKey] ?? null
      if (record && !record.unreadable && record.repoRoot !== repoRoot) {
        record.repoRoot = repoRoot
        await writeStore(this.path, store)
      }
      return response(repoRoot, record, skipped.get(repoKey) ?? 0)
    })
  }

  async repos(): Promise<readonly string[]> {
    return serialized(this.path, async () => {
      const { file } = await readStore(this.path)
      return Object.values(file.repos)
        .map((record) => record.repoRoot)
        .filter((root) => root.length > 0)
    })
  }

  async mirrorTaskDone(repo: unknown, taskId: string): Promise<RepoIssues | null> {
    if (!taskId) return null
    const resolved = await resolveRepo(repo).catch((err) => {
      if (err instanceof Error && err.message === NOT_A_REPO) return null
      throw err
    })
    if (!resolved) return null
    const { repoRoot, repoKey } = resolved
    return serialized(this.path, async () => {
      const { file: store, skipped } = await readStore(this.path)
      const record = store.repos[repoKey]
      if (!record) return null
      const issue = record.issues.find((i) => i.taskId === taskId)
      if (!issue || issue.status === "done") return null
      issue.status = "done"
      record.repoRoot = repoRoot
      await writeStore(this.path, store)
      return response(repoRoot, record, skipped.get(repoKey) ?? 0)
    })
  }

  async unlinkTask(repo: unknown, taskId: string): Promise<RepoIssues | null> {
    if (!taskId) return null
    const resolved = await resolveRepo(repo).catch((err) => {
      if (err instanceof Error && err.message === NOT_A_REPO) return null
      throw err
    })
    if (!resolved) return null
    const { repoRoot, repoKey } = resolved
    return serialized(this.path, async () => {
      const { file: store, skipped } = await readStore(this.path)
      const record = store.repos[repoKey]
      if (!record) return null
      const issue = record.issues.find((i) => i.taskId === taskId)
      if (!issue) return null
      issue.taskId = undefined
      record.repoRoot = repoRoot
      await writeStore(this.path, store)
      return response(repoRoot, record, skipped.get(repoKey) ?? 0)
    })
  }

  async mutate(repo: unknown, op: unknown): Promise<RepoIssues> {
    const { repoRoot, repoKey } = await resolveRepo(repo)
    if (!op || typeof op !== "object" || Array.isArray(op) || typeof (op as { type?: unknown }).type !== "string") {
      throw new Error("missing op")
    }
    return serialized(this.path, async () => {
      const { file: store, skipped } = await readStore(this.path)
      let record = store.repos[repoKey]
      if (!record) {
        record = { repoRoot, nextId: 1, issues: [], unusable: [] }
        store.repos[repoKey] = record
      }
      if (record.unreadable) {
        throw new Error(
          `${ISSUE_STORE_UNREADABLE_CODE}: ${repoRoot}'s record in ${this.path} has a non-array "issues" — refusing to write over stories this build cannot read`,
        )
      }
      record.repoRoot = repoRoot
      const typed = op as IssueOp
      if (typed.type === "create") {
        if (typeof typed.title !== "string" || typed.title.trim().length === 0) {
          throw new Error("create requires a non-empty title")
        }
        if (typed.body !== undefined && typeof typed.body !== "string") throw new Error("body must be a string")
        const due = readDue(typed.due, false)
        record.issues = [
          {
            id: record.nextId,
            title: typed.title,
            status: "open",
            created: issuesToday(),
            body: typeof typed.body === "string" ? typed.body : "",
            ...(due ? { due } : {}),
          },
          ...record.issues,
        ]
        record.nextId += 1
      } else if (typed.type === "setStatus") {
        if (typeof typed.id !== "number") throw new Error("setStatus requires a numeric id")
        if (!isValidStatus(typed.status)) throw new Error(`invalid status: must be one of ${ISSUE_STATUSES.join(", ")}`)
        const issue = record.issues.find((i) => i.id === typed.id)
        if (!issue) throw new Error(`${ISSUE_NOT_FOUND_CODE}: no issue #${typed.id}`)
        issue.status = typed.status
      } else if (typed.type === "update") {
        if (typeof typed.id !== "number") throw new Error("update requires a numeric id")
        if (typed.title !== undefined && (typeof typed.title !== "string" || typed.title.trim().length === 0)) {
          throw new Error("title must be a non-empty string")
        }
        if (typed.body !== undefined && typeof typed.body !== "string") throw new Error("body must be a string")
        if (
          typed.taskId !== undefined &&
          typed.taskId !== null &&
          (typeof typed.taskId !== "string" || typed.taskId.length === 0)
        ) {
          throw new Error("taskId must be a non-empty string or null")
        }
        const due = readDue(typed.due, true)
        const issue = record.issues.find((i) => i.id === typed.id)
        if (!issue) throw new Error(`${ISSUE_NOT_FOUND_CODE}: no issue #${typed.id}`)
        if (typeof typed.title === "string") issue.title = typed.title
        if (typeof typed.body === "string") issue.body = typed.body
        if (typed.taskId !== undefined) issue.taskId = typed.taskId === null ? undefined : (typed.taskId as string)
        if (due === null) issue.due = undefined
        else if (due !== undefined) issue.due = due
      } else if (typed.type === "link") {
        if (typeof typed.id !== "number") throw new Error("link requires a numeric id")
        if (typeof typed.taskId !== "string" || typed.taskId.length === 0) {
          throw new Error("link requires a non-empty taskId")
        }
        const issue = record.issues.find((i) => i.id === typed.id)
        if (!issue) throw new Error(`${ISSUE_NOT_FOUND_CODE}: no issue #${typed.id}`)
        issue.taskId = typed.taskId
      } else if (typed.type === "unlink") {
        if (typeof typed.id !== "number") throw new Error("unlink requires a numeric id")
        const issue = record.issues.find((i) => i.id === typed.id)
        if (!issue) throw new Error(`${ISSUE_NOT_FOUND_CODE}: no issue #${typed.id}`)
        issue.taskId = undefined
      } else if (typed.type === "delete") {
        if (typeof typed.id !== "number") throw new Error("delete requires a numeric id")
        const nextIssues = record.issues.filter((i) => i.id !== typed.id)
        if (nextIssues.length === record.issues.length)
          throw new Error(`${ISSUE_NOT_FOUND_CODE}: no issue #${typed.id}`)
        record.issues = nextIssues
      } else {
        throw new Error(`unknown op type: ${(typed as { type: string }).type}`)
      }
      await writeStore(this.path, store)
      return response(repoRoot, record, skipped.get(repoKey) ?? 0)
    })
  }
}
