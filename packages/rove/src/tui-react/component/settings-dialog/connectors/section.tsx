/** @jsxImportSource @opentui/react */

import { TextAttributes } from "@opentui/core"
import {
  type ConnectorHealthMap,
  connectorHealthText,
  connectorSetUpText,
} from "@sma1lboy/rove-core/connectors/health.ts"
import { useEffect, useState } from "react"
import { chatConnectorStatuses } from "../../../../connectors/registry"
import { useTheme } from "../../../context/theme"
import { useT } from "../../../i18n"

type Statuses = Awaited<ReturnType<typeof chatConnectorStatuses>>

export function ConnectorSettingsSection(props: { health: ConnectorHealthMap | null }) {
  const { theme } = useTheme()
  const t = useT()
  const [rows, setRows] = useState<Statuses>([])
  useEffect(() => {
    let live = true
    void chatConnectorStatuses(props.health ?? {}).then((next) => live && setRows(next))
    return () => {
      live = false
    }
  }, [props.health])

  return (
    <box flexDirection="column" gap={1}>
      <box flexDirection="column">
        <text fg={theme.text} attributes={TextAttributes.BOLD}>
          {t("connectors.title")}
        </text>
        <text fg={theme.textMuted} wrapMode="word">
          {t("connectors.hint")}
        </text>
      </box>
      {rows.map((row) => {
        const text = row.health ? connectorHealthText(row.id, row.health, t) : null
        const state = row.health?.state
        return (
          <box key={row.id} flexDirection="column">
            <text fg={theme.text}>{[t(`connectors.app.${row.id}`), row.account].filter(Boolean).join(" · ")}</text>
            <text
              fg={state === "down" ? theme.warning : state === "receiving" ? theme.success : theme.textMuted}
              wrapMode="word"
            >
              {text?.state ?? connectorSetUpText(row.id, t)}
            </text>
            {text?.fix ? (
              <text fg={theme.textMuted} wrapMode="word">
                {text.fix}
              </text>
            ) : null}
          </box>
        )
      })}
    </box>
  )
}
