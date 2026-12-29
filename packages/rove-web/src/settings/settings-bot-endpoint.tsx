import { INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { Group, Row } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { Stale } from "@sma1lboy/rove-ui/stale.tsx"
import { useRef, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { ahead, useRemembered } from "../lib/remembered.ts"
import { toast } from "../ui.ts"
import { TextRow } from "../ui/controls/settings-rows.tsx"
import { SectionPending } from "../ui/controls/stale.tsx"

interface Endpoint {
  readonly baseUrl: string
  readonly model: string
  readonly keyHint: string
}

export function BotEndpoint({ client }: { client: BridgeClient }) {
  const { value, stale, failed, error, reload } = useRemembered<Endpoint>(client, "bots.endpoint", undefined)
  const [key, setKey] = useState("")
  const cancelKey = useRef(false)
  const queue = useRef<Array<{ readonly id: string; readonly token: number }>>([])
  const seq = useRef(0)
  const chain = useRef<Promise<void>>(Promise.resolve())
  if (!value) return <SectionPending failed={failed} error={error} onRetry={reload} />
  const save = (args: Record<string, string>, notify = false): Promise<unknown> => {
    const id = JSON.stringify(args)
    if (queue.current.at(-1)?.id === id) return Promise.resolve()
    const token = ++seq.current
    queue.current.push({ id, token })
    const change = (now: Endpoint): Endpoint => ({
      ...now,
      ...(typeof args.baseUrl === "string" ? { baseUrl: args.baseUrl } : {}),
      ...(typeof args.model === "string" ? { model: args.model } : {}),
    })
    return ahead(client, "bots.endpoint", undefined, change, () => {
      const run = chain.current.then(() => client.request<Endpoint>("bots.endpointSet", args))
      chain.current = run.then(
        () => undefined,
        () => undefined,
      )
      return run
    })
      .then(
        () => {
          if (args.token !== undefined) setKey((now) => (now.trim() === args.token ? "" : now))
        },
        (err) => {
          const message = errorText(err)
          if (notify) toast(message, "error")
          throw new Error(message)
        },
      )
      .finally(() => {
        queue.current = queue.current.filter((one) => one.token !== token)
      })
  }
  const commitKey = () => {
    if (cancelKey.current) {
      cancelKey.current = false
      return
    }
    if (key.trim()) void save({ token: key }, true).catch(() => {})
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
            className={INPUT}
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
