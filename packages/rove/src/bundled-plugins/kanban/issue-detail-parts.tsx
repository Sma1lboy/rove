/** @jsxImportSource @opentui/react */
import type { RemoteOrchestrator } from "@sma1lboy/rove-client/client/remote-orchestrator.ts"
import type { EventRow } from "@sma1lboy/rove-client/lib/issue-events-core.ts"
import { useEffect, useState } from "react"
import { host, hostFn } from "./host"

const useTheme = hostFn((h) => h.theme.useTheme)
const useT = hostFn((h) => h.i18n.useT)
const DialogLabel = hostFn((h) => h.dialog.DialogLabel)
const eventRows = hostFn((h) => h.issues.events.eventRows)

const AGE_CELLS = 4

export function IssueEventsSection(props: { taskId: string; orchestrator: RemoteOrchestrator | null }) {
  const { theme } = useTheme()
  const t = useT()
  const [rows, setRows] = useState<readonly EventRow[] | null>(null)

  useEffect(() => {
    const orch = props.orchestrator
    if (!orch) {
      setRows([])
      return
    }
    let live = true
    void orch
      .recentTaskEvents(props.taskId)
      .then((result) => {
        if (live) setRows(eventRows(result.events, Date.now(), host().issues.events.EVENT_FEED_LIMIT))
      })
      .catch(() => {
        if (live) setRows([])
      })
    return () => {
      live = false
    }
  }, [props.orchestrator, props.taskId])

  return (
    <box gap={0}>
      <DialogLabel label={t("kanban.detail.eventsLabel")} focused={false} />
      {rows === null ? (
        <text fg={theme.textMuted}>{t("kanban.detail.eventsLoading")}</text>
      ) : rows.length === 0 ? (
        <text fg={theme.textMuted}>{t("kanban.detail.eventsNone")}</text>
      ) : (
        rows.map((row) => (
          <box key={row.key} flexDirection="row" gap={1}>
            <text fg={theme.textMuted} wrapMode="none">
              {row.age.padStart(AGE_CELLS)}
            </text>
            <text fg={theme.text} wrapMode="none">
              {row.kind}
            </text>
            {row.tail ? (
              <text fg={theme.textMuted} wrapMode="none">
                · {row.tail}
              </text>
            ) : null}
          </box>
        ))
      )}
    </box>
  )
}
