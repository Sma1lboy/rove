import { createContext, useContext } from "react"
import { t } from "../i18n/index.ts"
import type { Notice } from "./transcript-data.ts"

export const TaskTitles = createContext<(taskId: string) => string | undefined>(() => undefined)

const ROVE_LABEL = {
  report: "transcript.roveReport",
  worker: "transcript.roveWorker",
  gate: "transcript.roveGate",
  skip: "inbox.skipped",
  routine: "transcript.roveRoutine",
} as const

export function useNoticeLabel(): (notice: Notice) => string {
  const titleOf = useContext(TaskTitles)
  return (notice) =>
    !notice.rove
      ? notice.kind
      : notice.rove === "peer"
        ? t("transcript.rovePeer", { who: (notice.from && titleOf(notice.from)) ?? t("transcript.roveSession") })
        : t(ROVE_LABEL[notice.rove])
}
