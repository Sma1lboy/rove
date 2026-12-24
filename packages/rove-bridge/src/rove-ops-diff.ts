import { createHash } from "node:crypto"
import { stat } from "node:fs/promises"
import { isAbsolute, join, normalize } from "node:path"
import type { WorktreeChangesMap } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import { type FilePart, readFilePart } from "@sma1lboy/rove-client/worktree/file-part.ts"
import {
  type DiffRefs,
  type PreviewScope,
  type WorktreeDiff,
  checkRef,
  worktreeDiff,
  worktreeRefs,
} from "@sma1lboy/rove-client/worktree/review-read.ts"
import { type TurnRef, worktreeTurnDiff, worktreeTurns } from "@sma1lboy/rove-client/worktree/turn-diff.ts"
import { ApiError } from "@sma1lboy/rove-core/lib/pure/api-error.ts"
import { isRemoteWorkspace } from "@sma1lboy/rove-core/machines/remote-workspace.ts"
import { localVersion } from "@sma1lboy/rove-core/worktree/file-on.ts"
import { resolveBase } from "@sma1lboy/rove-core/worktree/git-status.ts"
import { loadFileAt, loadFileContent, loadPreviewData } from "@sma1lboy/rove-core/worktree/preview-core.ts"
import type { SerializedTask } from "@sma1lboy/rove-daemon/daemon/contracts/protocol.ts"
import { flag } from "./ops/args.ts"
import { SwrCache } from "./ops/session/swr-cache.ts"
import type { BridgeApi } from "./ops/types.ts"
import { BridgeError, type DiffFileRow } from "./transport/protocol.ts"

const DIFF_FRESH_MS = 5_000
const DIFF_STALE_MS = 30_000

export interface DiffOps {
  diffFiles(taskId: string, fresh?: boolean): Promise<{ base: string | null; files: readonly DiffFileRow[] }>
  diffFile(
    taskId: string,
    path: string,
    scope: PreviewScope | "turn",
    ignoreWhitespace?: boolean,
    base?: string,
    content?: boolean,
    turn?: number,
  ): Promise<unknown>
  diffRefs(taskId: string): Promise<DiffRefs & { turns?: readonly TurnRef[] }>
}

async function readLocalDiffFile(
  task: SerializedTask,
  worktreePath: string,
  path: string,
  scope: PreviewScope | "turn",
  opts: { ignoreWhitespace: boolean },
  ref?: string,
  turn?: number,
): Promise<unknown> {
  if (scope === "turn") {
    return worktreeTurnDiff(worktreePath, task.sharesWorkspaceOf ?? task.id, path, {
      ...opts,
      ...(turn !== undefined ? { turn } : {}),
    }).catch((err: unknown) => {
      throw err instanceof ApiError ? new BridgeError(err.code, err.message) : err
    })
  }
  if (scope === "working") return loadPreviewData(worktreePath, path, undefined, opts)
  let base: string | null
  if (ref !== undefined) {
    base = await checkRef(worktreePath, ref)
    if (!base) throw new BridgeError("BAD_REF", `${ref} is not a commit in this repository`)
  } else {
    base = await resolveBase(worktreePath, task.prStatus?.baseRef)
  }
  if (!base) throw new BridgeError("NO_BASE", "could not resolve a base branch for this task")
  return loadPreviewData(worktreePath, path, scope === "task" ? { base, working: true } : { base }, opts)
}

function changesStamp(changes: WorktreeChangesMap | null | undefined, worktreePath: string): string {
  if (!changes || !changes.has(worktreePath)) return ""
  const c = changes.get(worktreePath)
  return c ? `${c.added}:${c.deleted}:${c.ahead ?? ""}:${c.behind ?? ""}` : "err"
}

async function versioned<T>(look: () => Promise<FilePart>, read: () => Promise<T>): Promise<T> {
  const version = await look().then(
    (part) => part.version,
    (err) => (err?.code === "NOT_FOUND" ? null : undefined),
  )
  const data = await read()
  if (!data || typeof data !== "object") return data
  const { kind, text } = data as { kind?: unknown; text?: unknown }
  const whole = kind === "code" && typeof text === "string" && !text.includes("\0")
  const rev = whole ? createHash("sha256").update(text).digest("hex") : undefined
  return { ...data, ...(version === undefined ? {} : { version }), ...(rev === undefined ? {} : { rev }) }
}

export function createDiffOps(
  api: BridgeApi,
  getTask: (taskId: string) => Promise<SerializedTask>,
  readChanges?: () => WorktreeChangesMap | null,
): DiffOps {
  const filesCache = new SwrCache<string, WorktreeDiff>({
    maxEntries: 48,
    freshMs: DIFF_FRESH_MS,
    staleMs: DIFF_STALE_MS,
  })
  const refsCache = new SwrCache<string, DiffRefs & { turns?: readonly TurnRef[] }>({
    maxEntries: 48,
    freshMs: DIFF_FRESH_MS,
    staleMs: DIFF_STALE_MS,
  })
  const fileCache = new SwrCache<string, unknown>({
    maxEntries: 64,
    freshMs: DIFF_FRESH_MS,
    staleMs: DIFF_STALE_MS,
  })
  return {
    async diffFiles(taskId, fresh) {
      if (api.machineOf?.(taskId)) {
        return api.verb<WorktreeDiff>("worktree-diff", [flag("task-id", taskId)]).catch((err: unknown) => {
          if (err instanceof BridgeError && err.code === "NO_WORKTREE") return { base: null, files: [] }
          throw err
        })
      }
      const task = await getTask(taskId)
      if (!task.worktreePath) return { base: null, files: [] }
      if (isRemoteWorkspace(task.worktreePath))
        return api.verb<WorktreeDiff>("worktree-diff", [flag("task-id", taskId)])
      const wt = task.worktreePath
      const key = `${wt}\0${task.prStatus?.baseRef ?? ""}\0${changesStamp(readChanges?.(), wt)}`
      return filesCache.get(key, () => worktreeDiff(wt, task.prStatus?.baseRef), { fresh })
    },

    async diffRefs(taskId) {
      if (api.machineOf?.(taskId)) return api.verb<DiffRefs>("worktree-refs", [flag("task-id", taskId)])
      const task = await getTask(taskId)
      if (!task.worktreePath) throw new BridgeError("NO_WORKTREE", `task ${taskId} has no worktree yet`)
      if (isRemoteWorkspace(task.worktreePath)) return api.verb<DiffRefs>("worktree-refs", [flag("task-id", taskId)])
      const wt = task.worktreePath
      const ownerId = task.sharesWorkspaceOf ?? task.id
      const key = `${wt}\0${ownerId}\0${changesStamp(readChanges?.(), wt)}`
      return refsCache.get(key, async () => {
        const [refs, turns] = await Promise.all([worktreeRefs(wt), worktreeTurns(wt, ownerId)])
        return { ...refs, turns }
      })
    },

    async diffFile(taskId, path, scope, ignoreWhitespace, ref, content, turn) {
      const elsewhere = isAbsolute(path) && scope === "working"
      if ((isAbsolute(path) && !elsewhere) || normalize(path).split(/[\\/]/).includes("..")) {
        throw new BridgeError("BAD_ARGS", "path must be relative to the worktree")
      }
      if (ref !== undefined && scope !== "task")
        throw new BridgeError("BAD_ARGS", "base only applies to the task scope")
      const viaVerb = () =>
        api.verb<unknown>("worktree-diff-file", [
          flag("task-id", taskId),
          flag("path", path),
          flag("scope", scope),
          ...(ref !== undefined ? [flag("base", ref)] : []),
          ...(turn !== undefined ? [flag("turn", String(turn))] : []),
          ...(ignoreWhitespace ? ["--ignore-whitespace"] : []),
        ])
      const whole = scope === "working" && content === true
      const farFile = () => {
        const look = [flag("task-id", taskId), flag("path", path), flag("length", "1")]
        return whole ? versioned(() => api.verb<FilePart>("worktree-file-part", look), viaVerb) : viaVerb()
      }
      if (api.machineOf?.(taskId)) return farFile()
      const task = await getTask(taskId)
      if (!task.worktreePath) throw new BridgeError("NO_WORKTREE", `task ${taskId} has no worktree yet`)
      if (isRemoteWorkspace(task.worktreePath)) return farFile()
      const wt = task.worktreePath
      const text = () => (elsewhere ? loadFileAt(wt, path) : loadFileContent(wt, path))
      if (whole) return versioned(() => readFilePart(wt, path, 0, 1), text)
      if (elsewhere) return text()
      const version = await stat(join(wt, path)).then(localVersion, () => "")
      const key = `${wt}\0${path}\0${version}\0${scope}\0${ignoreWhitespace === true ? 1 : 0}\0${ref ?? ""}\0${turn ?? ""}\0${changesStamp(readChanges?.(), wt)}`
      return fileCache.get(key, () =>
        readLocalDiffFile(task, wt, path, scope, { ignoreWhitespace: ignoreWhitespace === true }, ref, turn),
      )
    },
  }
}
