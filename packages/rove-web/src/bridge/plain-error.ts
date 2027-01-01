import { t } from "../i18n/index.ts"

const CAUSES = [
  [/\bENOSPC\b|no space left on device/i, "connect.diskFull"],
  [/\bRove is not allowed to (?:read|do this with) (.+)/, "connect.noPermission"],
  [/\b(?:EACCES|EPERM)\b/, "connect.noPermission"],
  [/\bWORKTREE_PATH_TAKEN: .*: (.+)/, "connect.folderTaken"],
  [/\bEROFS\b/, "connect.readOnlyDisk"],
] as const

export function plainError(message: string): string {
  for (const [pattern, key] of CAUSES) {
    const found = pattern.exec(message)
    if (found) return t(key, { detail: found[1] ?? message.split("\n")[0] ?? message })
  }
  return message
}

export const ANSWER_TEXT: Readonly<Record<string, string>> = {
  ANSWER_TOO_LARGE: "connect.answerTooLarge",
  ANSWER_WAITS: "connect.answerWaits",
  WORKTREE_GONE: "connect.folderGone",
}
