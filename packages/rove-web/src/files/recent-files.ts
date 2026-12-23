import { keptMap } from "../lib/kept/kept-map.ts"

const MAX_SESSIONS = 50
const MAX_FILES = 20

const opened = keptMap(
  "rove.web.recentFiles",
  MAX_SESSIONS,
  (raw): raw is readonly string[] => Array.isArray(raw) && raw.every((path) => typeof path === "string"),
)

export const recentFiles = (taskId: string): readonly string[] => opened.get(taskId) ?? []

export function rememberFile(taskId: string, path: string): void {
  opened.set(taskId, [path, ...recentFiles(taskId).filter((other) => other !== path)].slice(0, MAX_FILES))
}
