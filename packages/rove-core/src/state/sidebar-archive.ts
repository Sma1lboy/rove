export const ARCHIVE_ON_LAST_TAB_CLOSE_KEY = "sidebar.archiveOnLastTabClose"

export function isArchiveOnLastTabClose(raw: unknown): boolean {
  return raw === true
}

export function shouldArchiveOnLastTabClose(raw: unknown, taskKind?: "task" | "dir"): boolean {
  return isArchiveOnLastTabClose(raw) && taskKind !== "dir"
}
