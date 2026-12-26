import { homedir } from "node:os"
import { tildify } from "@sma1lboy/rove-core/lib/node/path-home.ts"
import { truncateStart } from "@sma1lboy/rove-core/lib/pure/display/truncate.ts"
import type { Task } from "@sma1lboy/rove-core/types/task.ts"
import { repoBasename } from "./groups"

const PATH_LABEL_MAX = 24

export function rowLiveBranchPath(task: Task): string {
  if (task.kind !== "dir") return ""
  return task.worktreePath || task.repo || ""
}

const AUTO_DIR_TITLE = /^\S+-[0-9a-z]{4}$/

export function isNamedDir(task: Task): boolean {
  const title = task.title.trim()
  if (task.connector === "bot") return title !== ""
  return task.kind === "dir" && title !== repoBasename(task.repo) && !AUTO_DIR_TITLE.test(title)
}

export function worktreeRowLabel(
  task: Task,
  opts: { readonly liveBranch?: string; readonly home?: string } = {},
): string {
  const title = task.title.trim()
  const namedDir = isNamedDir(task)
  if (title && (task.parentTaskId !== undefined || task.kind === "task" || namedDir)) return title
  const branch = (opts.liveBranch ?? task.branch) || task.branch
  if (branch) return branch
  if (task.kind !== "dir" && task.title) return task.title
  const path = task.worktreePath || task.repo
  if (path) {
    const home = opts.home ?? homedir()
    const tildified = tildify(path, home)
    return truncateStart(tildified, PATH_LABEL_MAX)
  }
  return task.title || "scratch"
}
