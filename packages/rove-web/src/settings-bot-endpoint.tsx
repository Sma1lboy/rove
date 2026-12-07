import { useState } from "react"
import type { BridgeClient } from "./bridge.ts"
import { errorText } from "./dialogs.tsx"
import { t } from "./i18n/index.ts"
import { remember } from "./remembered.ts"
import { Group, Row, TextRow, useSectionReply } from "./settings-rows.tsx"
import { toast } from "./ui.ts"
import { SETTINGS_INPUT } from "./ui/settings.ts"

interface Endpoint {
  readonly baseUrl: string
  readonly model: string
  readonly keyHint: string
}

export function BotEndpoint({ client }: { client: BridgeClient }) {
  const { value, reload } = useSectionReply<Endpoint>(client, "bots.endpoint")
  const [key, setKey] = useState("")
  if (!value) return null
  const save = (args: Record<string, string>) =>
    void client.request<Endpoint>("bots.endpointSet", args).then(
      (next) => {
        remember(client, "bots.endpoint", undefined, next)
        setKey("")
        void reload()
      },
      (e) => toast(errorText(e), "error"),
    )
  const commitKey = () => key.trim() && save({ token: key })
  return (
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
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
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
  )
}
