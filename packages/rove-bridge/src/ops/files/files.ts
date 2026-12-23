import { isAbsolute } from "node:path"
import { FILE_PART_MAX_BYTES } from "@sma1lboy/rove-client/worktree/file-part.ts"
import { loadStateFile, updateStateFile } from "@sma1lboy/rove-core/state/store.ts"
import {
  type DiffComment,
  diffCommentsKey,
  formatDiffComments,
  unsentComments,
} from "@sma1lboy/rove-core/worktree/diff-comments.ts"
import { listFiles, listIgnoredFiles } from "@sma1lboy/rove-core/worktree/git-status.ts"
import { BridgeError, optInt } from "../../transport/protocol.ts"
import { absPath, bool, flag, optText, sendReason, tabId, taskId, taskWorktree, text } from "../args.ts"
import { SwrCache } from "../session/swr-cache.ts"
import type { Args, BridgeApi, OpSpec, OpTable } from "../types.ts"
import { type ListFiles, createListing } from "./listing.ts"
import { outsideOnOlderRove } from "./older-rove.ts"
import { createSearchOps } from "./search.ts"

const MAX_FILES = 50_000
const MAX_NOTES = 200
const NOTE_MAX = 4_000
const PATH_MAX = 1_024
const ANY_PATH_MAX = 4_096
const MAX_LINE = 10_000_000
const CODE_MAX = 8_000
const WORKTREES_FRESH_MS = 30_000
const WORKTREES_STALE_MS = 5 * 60_000

export interface NoteStore {
  read(taskId: string): readonly DiffComment[]
  update(taskId: string, mutate: (notes: readonly DiffComment[]) => readonly DiffComment[]): void
}

const stateNoteStore: NoteStore = {
  read(id) {
    const v = loadStateFile()[diffCommentsKey(id)]
    return Array.isArray(v) ? (v as DiffComment[]) : []
  },
  update(id, mutate) {
    updateStateFile((state) => {
      const v = state[diffCommentsKey(id)]
      state[diffCommentsKey(id)] = mutate(Array.isArray(v) ? (v as DiffComment[]) : []) as never
      return undefined
    })
  },
}

interface FilesDeps {
  readonly listFiles: (worktree: string) => Promise<string[]>
  readonly listIgnored?: (worktree: string) => Promise<string[]>
  readonly notes: NoteStore
  readonly now: () => number
  readonly newId: () => string
}

const defaultDeps: FilesDeps = {
  listFiles: (worktree) => listFiles(worktree),
  listIgnored: (worktree) => listIgnoredFiles(worktree),
  notes: stateNoteStore,
  now: Date.now,
  newId: () => crypto.randomUUID(),
}

interface TaskWorktreeShape {
  readonly worktreePath?: string | null
}

function relPath(args: Args, name: string): string {
  const v = text(args, name, PATH_MAX)
  if (v.startsWith("/") || v.includes("\0") || v.split(/[\\/]/).includes("..")) {
    throw new BridgeError("BAD_ARGS", `${name} must be relative to the worktree`)
  }
  return v
}

function lineNo(args: Args, name: string): number {
  const v = optInt(args, name, 1, MAX_LINE)
  if (v === undefined) throw new BridgeError("BAD_ARGS", `${name} must be an integer in 1..${MAX_LINE}`)
  return v
}

const normPath = (p: string): string => p.replace(/^\/private\//, "/")

interface WorktreeRow {
  readonly path: string
  readonly [k: string]: unknown
}
interface WorktreeProjectRow {
  readonly repo: string
  readonly worktrees: readonly WorktreeRow[]
}
interface TaskListRes {
  readonly tasks: readonly { readonly id: string; readonly kind?: string; readonly worktreePath?: string | null }[]
}

async function runFilesList(list: ListFiles, args: Args, api: BridgeApi) {
  const { files, key, root } = await list(taskId(args), api, args.refresh === true ? "fresh" : "current")
  if (args.known === key) return { unchanged: true }
  const truncated = files.length > MAX_FILES
  return { files: truncated ? files.slice(0, MAX_FILES) : files, truncated, replyKey: key, ...(root ? { root } : {}) }
}

function runReviewAdd(deps: FilesDeps, args: Args) {
  const id = taskId(args)
  const line = lineNo(args, "line")
  const startLine = optInt(args, "startLine", 1, MAX_LINE)
  if (startLine !== undefined && startLine > line) throw new BridgeError("BAD_ARGS", "startLine is after line")
  const code = optText(args, "code", CODE_MAX)
  const note: DiffComment = {
    id: deps.newId(),
    filePath: isAbsolute(text(args, "filePath", PATH_MAX))
      ? text(args, "filePath", PATH_MAX)
      : relPath(args, "filePath"),
    ...(startLine !== undefined && startLine !== line ? { startLine } : {}),
    line,
    body: text(args, "body", NOTE_MAX),
    ...(code ? { code } : {}),
    createdAt: deps.now(),
  }
  deps.notes.update(id, (cur) => {
    if (cur.length < MAX_NOTES) return [...cur, note]
    const sent = cur.filter((c) => c.sentAt !== undefined).sort((a, b) => (a.sentAt ?? 0) - (b.sentAt ?? 0))
    if (sent.length === 0)
      throw new BridgeError("TOO_MANY_NOTES", `a task keeps at most ${MAX_NOTES} notes that are not sent yet`)
    const oldest = new Set(sent.slice(0, cur.length - MAX_NOTES + 1).map((c) => c.id))
    return [...cur.filter((c) => !oldest.has(c.id)), note]
  })
  return { note }
}

function runReviewEdit(deps: FilesDeps, args: Args) {
  const id = taskId(args)
  const noteId = text(args, "id", 128)
  const body = text(args, "body", NOTE_MAX)
  let note: DiffComment | undefined
  deps.notes.update(id, (cur) =>
    cur.map((c) => {
      if (c.id !== noteId || c.sentAt !== undefined) return c
      note = { ...c, body }
      return note
    }),
  )
  if (!note) throw new BridgeError("NOT_FOUND", "no such note waiting to be sent")
  return { note }
}

async function runReviewSend(deps: FilesDeps, sending: Set<string>, args: Args, api: BridgeApi) {
  const id = taskId(args)
  const tab = args.tabId === undefined || args.tabId === null || args.tabId === "" ? undefined : tabId(args)
  if (sending.has(id)) throw new BridgeError("SEND_IN_FLIGHT", "this task's notes are already being sent")
  const unsent = unsentComments(deps.notes.read(id) as DiffComment[])
  if (unsent.length === 0) return { sent: 0, delivered: true }
  sending.add(id)
  try {
    const worktree = api.machineOf?.(id)
      ? undefined
      : await taskWorktree<TaskWorktreeShape>(api, id)
          .then((r) => r.worktree)
          .catch(() => undefined)
    const prompt = formatDiffComments(unsent, worktree)
    const res = await api.verb<{
      delivered?: boolean
      targetState?: string
      targetDetail?: string
      reason?: unknown
    }>("send", [flag("task-id", id), "--plain", flag("prompt", prompt), ...(tab ? [flag("tab", tab)] : [])])
    if (res.delivered !== true || res.targetState) {
      return {
        sent: 0,
        delivered: false,
        reason:
          sendReason(res.targetDetail ?? res.reason) ??
          (res.targetState ? `engine is ${res.targetState}` : "not confirmed"),
      }
    }
    const delivered = new Map(unsent.map((c) => [c.id, c.body]))
    const sentAt = deps.now()
    deps.notes.update(id, (cur) =>
      cur.map((c) => (c.sentAt === undefined && delivered.get(c.id) === c.body ? { ...c, sentAt } : c)),
    )
    return { sent: unsent.length, delivered: true }
  } finally {
    sending.delete(id)
  }
}

async function runWorktreesList(
  worktreesCache: SwrCache<string, { readonly projects: readonly WorktreeProjectRow[] }>,
  args: Args,
  api: BridgeApi,
) {
  const network = args.network === undefined ? true : args.network === true
  if (args.network !== undefined && typeof args.network !== "boolean") {
    throw new BridgeError("BAD_ARGS", "network must be a boolean")
  }
  const key = network ? "net" : "local"
  const [list, tasks] = await Promise.all([
    worktreesCache.get(key, () => api.rpc<{ projects: readonly WorktreeProjectRow[] }>("worktree.list", { network }), {
      fresh: args.refresh === true,
    }),
    api.localTasks ? Promise.resolve(api.localTasks()) : api.rpc<TaskListRes>("task.list").then((r) => r.tasks),
  ])
  const byPath = new Map<string, { readonly id: string; readonly kind?: string }>()
  for (const x of tasks) {
    if (x.worktreePath) {
      const p = normPath(x.worktreePath)
      if (!byPath.has(p)) byPath.set(p, x)
    }
  }
  return {
    projects: list.projects.map((p) => ({
      repo: p.repo,
      worktrees: p.worktrees.map((w) => {
        const t = byPath.get(normPath(w.path))
        return t ? { ...w, taskId: t.id, taskKind: t.kind ?? "task" } : w
      }),
    })),
  }
}

async function runWorktreesRemove(
  worktreesCache: SwrCache<string, { readonly projects: readonly WorktreeProjectRow[] }>,
  args: Args,
  api: BridgeApi,
) {
  const path = absPath(args, "path")
  const force = bool(args, "force")
  const known = await api.rpc<{ projects: readonly WorktreeProjectRow[] }>("worktree.list", { network: false })
  if (!known.projects.some((p) => p.worktrees.some((w) => w.path === path))) {
    throw new BridgeError("UNKNOWN_WORKTREE", "that path is not a listed worktree")
  }
  try {
    const res = await api.rpc<{ removed: boolean; residue?: { path: string; reason: string } }>("worktree.remove", {
      path,
      force,
    })
    worktreesCache.clear()
    return { removed: res.removed, ...(res.residue ? { residue: res.residue } : {}) }
  } catch (err) {
    if (err instanceof BridgeError && err.message.startsWith("DIRTY_WORKTREE: ")) {
      throw new BridgeError("DIRTY_WORKTREE", err.message.slice("DIRTY_WORKTREE: ".length))
    }
    throw err
  }
}

export function createFilesOps(deps: FilesDeps = defaultDeps): OpTable {
  const spec = (s: OpSpec): OpSpec => s
  const sending = new Set<string>()
  const list = createListing(deps)
  const ignored = createListing({
    listFiles: deps.listIgnored ?? (async () => []),
    now: deps.now,
    flags: ["--ignored"],
    besideFiles: deps.listFiles,
  })
  const worktreesCache = new SwrCache<string, { readonly projects: readonly WorktreeProjectRow[] }>({
    maxEntries: 4,
    freshMs: WORKTREES_FRESH_MS,
    staleMs: WORKTREES_STALE_MS,
    now: deps.now,
  })
  return {
    ...createSearchOps(list, ignored, deps.now),
    "files.list": spec({
      kind: "read",
      destructive: false,
      wraps: "listFiles(worktree) — tracked + untracked-not-ignored files",
      run: (args, { api }) => runFilesList(list, args, api),
    }),
    "file.read": spec({
      kind: "read",
      destructive: false,
      wraps:
        "rove api worktree-file — one markdown/HTML/SVG/image/PDF/CSS/JS/font file on the task's computer (5 MB cap), base64",
      async run(args, { api }) {
        return api
          .verb("worktree-file", [flag("task-id", taskId(args)), flag("path", text(args, "path", ANY_PATH_MAX))])
          .catch(outsideOnOlderRove)
      },
    }),
    "file.part": spec({
      kind: "read",
      destructive: false,
      wraps: "rove api worktree-file-part — one byte range (2 MB at most) of any file on the task's computer, base64",
      async run(args, { api }) {
        const offset = optInt(args, "offset", 0, Number.MAX_SAFE_INTEGER) ?? 0
        const length = optInt(args, "length", 1, FILE_PART_MAX_BYTES) ?? FILE_PART_MAX_BYTES
        return api.verb("worktree-file-part", [
          flag("task-id", taskId(args)),
          flag("path", text(args, "path", ANY_PATH_MAX)),
          flag("offset", String(offset)),
          flag("length", String(length)),
        ])
      },
    }),
    "review.list": spec({
      kind: "read",
      destructive: false,
      wraps: "state.json diffComments.<taskId>",
      async run(args) {
        const notes = deps.notes.read(taskId(args))
        return { notes, unsent: unsentComments(notes as DiffComment[]).length }
      },
    }),
    "review.add": spec({
      kind: "write",
      destructive: false,
      wraps: "state.json diffComments.<taskId> (append)",
      async run(args) {
        return runReviewAdd(deps, args)
      },
    }),
    "review.edit": spec({
      kind: "write",
      destructive: false,
      wraps: "state.json diffComments.<taskId> (rewrite one note's text in place)",
      async run(args) {
        return runReviewEdit(deps, args)
      },
    }),
    "review.remove": spec({
      kind: "write",
      destructive: true,
      wraps: "state.json diffComments.<taskId> (drop one note)",
      async run(args) {
        const id = taskId(args)
        const noteId = text(args, "id", 128)
        let removed = false
        deps.notes.update(id, (cur) => {
          const next = cur.filter((c) => c.id !== noteId)
          removed = next.length !== cur.length
          return next
        })
        return { removed }
      },
    }),
    "review.send": spec({
      kind: "write",
      destructive: false,
      wraps: "rove api send --plain (all unsent notes as one prompt; sentAt only on confirmed delivery)",
      run: (args, { api }) => runReviewSend(deps, sending, args, api),
    }),
    "worktrees.list": spec({
      kind: "read",
      destructive: false,
      wraps: "daemon RPC worktree.list {network} + task.list (taskId/taskKind joined by path)",
      run: (args, { api }) => runWorktreesList(worktreesCache, args, api),
    }),
    "worktrees.remove": spec({
      kind: "write",
      destructive: true,
      wraps: "daemon RPC worktree.remove {path, force}",
      run: (args, { api }) => runWorktreesRemove(worktreesCache, args, api),
    }),
  }
}

export const filesOps: OpTable = createFilesOps()
