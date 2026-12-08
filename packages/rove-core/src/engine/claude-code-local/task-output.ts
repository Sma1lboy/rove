import { closeSync, existsSync, fstatSync, openSync, readSync, readdirSync } from "node:fs"
import { userInfo } from "node:os"
import { join } from "node:path"

const TAIL_BYTES = 4000

const claudeTmpRoot = (): string => join(process.env.CLAUDE_CODE_TMPDIR || "/tmp", `claude-${userInfo().uid}`)

// Claude Code sends no event with a running command's output: it writes the output to this file and deletes it when the command ends.
export function findClaudeTaskOutput(sessionId: string, taskId: string, root = claudeTmpRoot()): string | null {
  try {
    for (const dir of readdirSync(root)) {
      const path = join(root, dir, sessionId, "tasks", `${taskId}.output`)
      if (existsSync(path)) return path
    }
  } catch {}
  return null
}

export function readFileTail(path: string): string | null {
  try {
    const fd = openSync(path, "r")
    try {
      const size = fstatSync(fd).size
      const buf = Buffer.alloc(Math.min(size, TAIL_BYTES))
      readSync(fd, buf, 0, buf.length, size - buf.length)
      return buf.toString("utf8")
    } finally {
      closeSync(fd)
    }
  } catch {
    return null
  }
}
