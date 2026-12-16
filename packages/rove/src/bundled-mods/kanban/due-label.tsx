/** @jsxImportSource @opentui/react */
import type { Issue } from "@sma1lboy/rove-daemon/daemon/issues-store"
import type { ReactNode } from "react"
import { hostFn } from "./host"

const useTheme = hostFn((h) => h.theme.useTheme)
const useT = hostFn((h) => h.i18n.useT)
const issueDueState = hostFn((h) => h.issues.board.issueDueState)

export function DueLabel(props: { issue: Pick<Issue, "due" | "status"> }): ReactNode {
  const { theme } = useTheme()
  const t = useT()
  const state = issueDueState(props.issue)
  if (!state || !props.issue.due) return null
  const fg = state === "overdue" ? theme.error : state === "today" ? theme.warning : theme.textMuted
  return (
    <text fg={fg} wrapMode="none">
      {t(`kanban.due.${state}`, { date: props.issue.due })}
    </text>
  )
}
