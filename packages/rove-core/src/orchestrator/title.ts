import { withoutEngineNotes } from "../bots/quiet.ts"
import { attachmentNames, withoutAttachmentLines } from "../lib/pure/attachment-placeholders.ts"

export const TITLE_CHAR_CAP = 40

export const PLACEHOLDER_TASK_TITLE = "(new task)"

export const SHELL_TASK_TITLE = "shell"

export function sanitizeTaskTitle(title: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: these bytes are exactly what the sidebar cannot render.
  return title.replace(/[\u0000-\u0020\u007f-\u009f]+/g, " ").trim()
}

export function deriveTitleFromPrompt(prompt: string): string {
  if (typeof prompt !== "string") return ""
  const said = withoutEngineNotes(prompt)
  const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim()
  const collapsed = oneLine(withoutAttachmentLines(said)) || oneLine(attachmentNames(said).join(", "))
  if (collapsed.length === 0) return ""
  const points = [...collapsed]
  if (points.length <= TITLE_CHAR_CAP) return collapsed
  return `${points.slice(0, TITLE_CHAR_CAP).join("")}…`
}

export function isPlaceholderDerivedBranch(branch: string, taskId: string): boolean {
  const id6 = taskId.slice(-6).toLowerCase()
  if (branch === `rove/new-task-${id6}` || branch === `rove/new-task-${id6}`) return true
  return /^(?:[^/]+\/)?new-task(?:-\d+)?$/.test(branch)
}
