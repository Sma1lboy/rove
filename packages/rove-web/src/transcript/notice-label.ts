import { createContext, useContext } from "react"
import type { TasksPayload } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import { askLabel } from "../ui/chat/ask-label.ts"
import type { Notice } from "./transcript-data.ts"

export const TaskTitles = createContext<(taskId: string) => string | undefined>(() => undefined)
export const InBotChat = createContext(false)
export const AskStillOpen = createContext<(callId: string) => boolean>(() => false)
export const InProject = createContext<(path: string) => string | undefined>(() => undefined)
export const useToolName = (name: string): string => (useContext(InBotChat) && name === "Rove" ? "" : name)

export function taskMetaKey(rows: Pick<TasksPayload, "tasks" | "gates"> | null): string {
  if (!rows) return ""
  const tasks = rows.tasks
    .map(
      (r) =>
        `${r.id}:${r.label}:${r.workspace ?? ""}:${r.connector ?? ""}:${r.pr?.lifecycle ?? ""}:${r.pr?.number ?? ""}`,
    )
    .sort()
    .join("|")
  const gates = (rows.gates ?? []).map((g) => `${g.id}:${g.status}:${g.group ?? ""}`).join("|")
  return `${tasks}#${gates}`
}

const ROVE_LABEL = {
  report: "transcript.roveReport",
  worker: "transcript.roveWorker",
  gate: "transcript.roveGate",
  skip: "inbox.skipped",
  routine: "transcript.roveRoutine",
  continue: "transcript.roveContinue",
} as const

const STATUS = {
  succeeded: "transcript.noteDone",
  completed: "transcript.noteDone",
  failed: "transcript.failed",
  killed: "transcript.noteStopped",
  stopped: "transcript.noteStopped",
} as const

export const noticeStatus = (status: string): string =>
  status in STATUS ? t(STATUS[status as keyof typeof STATUS]) : status

const isTask = (notice: Notice): boolean => notice.kind === "task notification"
const isCommand = (notice: Notice): boolean => isTask(notice) && notice.summary.startsWith("Background command ")

export function noticeSummary(notice: Notice): string {
  if (notice.rove === "gate") return askLabel(notice.summary).text
  if (notice.rove === "continue") return ""
  if (!isCommand(notice)) return notice.summary
  return notice.status === "completed" ? "" : (notice.summary.match(/"(.+)"/)?.[1] ?? notice.summary)
}

export function useNoticeLabel(): (notice: Notice) => string {
  const titleOf = useContext(TaskTitles)
  return (notice) =>
    !notice.rove
      ? isTask(notice)
        ? t(isCommand(notice) ? "transcript.noteCommand" : "transcript.noteTask")
        : notice.kind
      : notice.rove === "peer"
        ? t("transcript.rovePeer", { who: (notice.from && titleOf(notice.from)) ?? t("transcript.roveSession") })
        : t(ROVE_LABEL[notice.rove])
}
