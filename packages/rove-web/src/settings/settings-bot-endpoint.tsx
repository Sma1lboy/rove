import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { Group, Row } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { Stale } from "@sma1lboy/rove-ui/stale.tsx"
import { useRef, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { remember, useRemembered } from "../lib/remembered.ts"
import { toast } from "../ui.ts"
import { TextRow } from "../ui/controls/settings-rows.tsx"
import { SectionPending } from "../ui/controls/stale.tsx"
import { SETTINGS_INPUT } from "../ui/pages/settings.ts"

interface Endpoint {
  readonly baseUrl: string
  readonly model: string
  readonly keyHint: string
}

export function BotEndpoint({ client }: { client: BridgeClient }) {
  const { value, stale, failed, error, reload } = useRemembered<Endpoint>(client, "bots.endpoint", undefined)
  const [key, setKey] = useState("")
  const cancelKey = useRef(false)
  if (!value) return <SectionPending failed={failed} error={error} onRetry={reload} />
  const save = (args: Record<string, string>) =>
    void client.request<Endpoint>("bots.endpointSet", args).then(
      (next) => {
        remember(client, "bots.endpoint", undefined, next)
        setKey("")
        reload()
      },
      (e) => toast(errorText(e), "error"),
    )
  const commitKey = () => {
    if (cancelKey.current) {
      cancelKey.current = false
      return
    }
    if (key.trim()) save({ token: key })
  }
  return (
    <Stale stale={stale}>
      <Group title={t("bots.endpoint")} hint={t("bots.endpointHint")} settingId="bots.endpoint">
        <TextRow
          settingId="bots.endpoint.url"
          label={t("bots.endpointUrl")}
          hint={t("bots.endpointUrlHint")}
          placeholder="http://127.0.0.1:3425"
          clearLabel={t("bots.endpointClear")}
          value={value.baseUrl}
          onCommit={(baseUrl) => save({ baseUrl })}
        />
        <Row label={t("bots.endpointKey")} hint={t("bots.endpointKeyHint")} settingId="bots.endpoint.key">
          <input
            className={SETTINGS_INPUT}
            type="password"
            autoComplete="off"
            spellCheck={false}
            aria-label={t("bots.endpointKey")}
            placeholder={value.keyHint ? t("bots.endpointKeySaved", { hint: value.keyHint }) : ""}
            value={key}
            disabled={!value.baseUrl}
            onChange={(e) => setKey(e.target.value)}
            onBlur={commitKey}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return
              if (e.key === "Enter") {
                e.preventDefault()
                e.currentTarget.blur()
              } else if (e.key === "Escape") {
                e.preventDefault()
                e.stopPropagation()
                e.nativeEvent.stopImmediatePropagation()
                cancelKey.current = true
                setKey("")
                e.currentTarget.blur()
              }
            }}
          />
        </Row>
        <TextRow
          settingId="bots.endpoint.model"
          label={t("bots.endpointModel")}
          hint={t("bots.endpointModelHint")}
          clearLabel={t("bots.endpointClear")}
          value={value.model}
          onCommit={(model) => save({ model })}
        />
      </Group>
    </Stale>
  )
}
