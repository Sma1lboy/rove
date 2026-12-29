import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { SETTINGS_VALUE } from "@sma1lboy/rove-ui/settings-recipes.ts"
import { Group, Row } from "@sma1lboy/rove-ui/settings-rows.tsx"
import { useCallback, useEffect, useState } from "react"
import type { BridgeClient } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { ConfirmInline } from "../ui/controls/confirm-inline.tsx"
import { FIELD, FIELD_LABEL } from "../ui/controls/form.ts"
import { Choice } from "../ui/controls/settings-rows.tsx"
import { SectionPending } from "../ui/controls/stale.tsx"
import { SETTINGS_ACTIONS, SETTINGS_STATUS } from "../ui/pages/settings.ts"
import { setVoiceAvailable } from "./dictation-button.tsx"
import { ThisBrowserRow } from "./this-browser-row.tsx"

const POLL_MS = 2000

type Backend = "off" | "local" | "cloud"

interface VoiceStatus {
  readonly up: boolean
  readonly ready: boolean
  readonly model: string | null
  readonly error: string | null
  readonly available: boolean
  readonly setup?: {
    readonly localInstalled: boolean
    readonly localModel?: string
    readonly localModels?: readonly {
      readonly id: string
      readonly title: string
      readonly downloadGb: number
      readonly diskGb: number
    }[]
    readonly install: { readonly phase: "idle" | "running" | "done" | "failed"; readonly line: string | null }
    readonly backend: Backend
    readonly cloud: { readonly baseURL: string; readonly model: string; readonly hasKey: boolean } | null
    readonly localSupported?: boolean
    readonly blocked: string | null
  }
}

function useVoiceStatus(client: BridgeClient) {
  const [status, setStatus] = useState<VoiceStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const accept = useCallback(
    (next: VoiceStatus) => {
      setStatus(next)
      setVoiceAvailable(client, next.available)
    },
    [client],
  )
  const refresh = useCallback(
    () => client.request<VoiceStatus>("voice.status").then(accept, (err) => setError(errorText(err))),
    [client, accept],
  )
  useEffect(() => void refresh(), [refresh])
  const moving = status?.setup?.install.phase === "running" || (status?.available === true && !status.ready)
  useEffect(() => {
    if (!moving) return
    const timer = window.setInterval(() => void refresh(), POLL_MS)
    return () => window.clearInterval(timer)
  }, [moving, refresh])
  return { status, error, setError, accept, retry: () => void refresh() }
}

export function VoiceSection({ client }: { client: BridgeClient }) {
  const { status, error, setError, accept, retry } = useVoiceStatus(client)
  const [busy, setBusy] = useState(false)
  const [asking, setAsking] = useState<"local" | "cloud" | null>(null)
  const setup = status?.setup
  const [fillingCloud, setFillingCloud] = useState(false)
  const [baseURL, setBaseURL] = useState("")
  const [model, setModel] = useState("")
  const [apiKey, setApiKey] = useState("")
  const [pickedModel, setPickedModel] = useState<string | null>(null)
  useEffect(() => {
    if (!setup?.cloud) return
    setBaseURL((now) => now || setup.cloud?.baseURL || "")
    setModel((now) => now || setup.cloud?.model || "")
  }, [setup?.cloud])

  const act = (op: string, args?: Record<string, unknown>) => {
    setBusy(true)
    setError(null)
    return client
      .request<VoiceStatus>(op, args)
      .then(accept, (err) => {
        setError(errorText(err))
        throw err
      })
      .finally(() => setBusy(false))
  }

  if (!status) return <SectionPending failed={error !== null} error={error ?? ""} row="h-11" onRetry={retry} />
  if (!setup) return <p className={SETTINGS_STATUS}>{status.model ?? t("voice.setup.unavailable")}</p>

  const install = setup.install
  const localOk = setup.localSupported !== false
  const installing = install.phase === "running"
  const shown: Backend = fillingCloud ? "cloud" : setup.backend
  const models = setup.localModels ?? []
  const local = models.find((m) => m.id === (pickedModel ?? setup.localModel)) ?? models[0]
  const current = setup.localInstalled && (!local || local.id === setup.localModel)
  const download = local?.downloadGb ?? 3.5
  const disk = local?.diskGb ?? 4
  const other = models.find((m) => m.id === setup.localModel)?.title ?? setup.localModel ?? ""
  const pick = (next: Backend) => {
    if (next === "cloud" && !setup.cloud?.hasKey) return setFillingCloud(true)
    setFillingCloud(false)
    /* act-ok: 1 backend choice holds the pick */
    return act("voice.configure", { backend: next })
  }
  const state =
    shown === "off"
      ? t(localOk ? "voice.setup.offHint" : "voice.setup.localUnsupported")
      : fillingCloud
        ? t("voice.setup.cloudNeeded")
        : shown === "local" && !setup.localInstalled
          ? t(installing ? "voice.setup.localInstalling" : "voice.setup.localNeeded")
          : status.ready
            ? t("voice.setup.ready", { model: status.model ?? "" })
            : (status.error ?? t("voice.setup.starting"))
  const localState = installing
    ? (install.line ?? t("voice.setup.installing"))
    : install.phase === "failed" && !current
      ? t("voice.setup.failed", { line: install.line ?? "" })
      : current
        ? t("voice.setup.installed", { size: disk })
        : !localOk
          ? t("voice.setup.localUnsupported")
          : (setup.blocked ??
            t(setup.localInstalled ? "voice.setup.localReplaces" : "voice.setup.localHint", { size: download, other }))
  return (
    <>
      <Group>
        <Choice
          settingId="voice.dictation"
          label={t("voice.setup.dictation")}
          hint={state}
          value={shown}
          picks={(["off", "local", "cloud"] as const)
            .filter((value) => value !== "local" || localOk || shown === "local")
            .map((value) => ({ value, label: t(`voice.setup.backend.${value}`) }))}
          onPick={pick}
        />
        <ThisBrowserRow available={status.available === true} />
      </Group>
      {(shown === "local" || setup.localInstalled || installing) && (
        <Group title={t("voice.setup.backend.local")}>
          {models.length > 1 && (
            <Choice
              label={t("voice.setup.model")}
              hint={t("voice.setup.localModelHint")}
              value={local?.id ?? ""}
              picks={models.map((m) => ({ value: m.id, label: m.title }))}
              onPick={(next) => installing || setPickedModel(next)}
            />
          )}
          <Row label={local?.title ?? t("voice.setup.localTitle")} hint={localState}>
            {installing ? (
              <span className={SETTINGS_VALUE}>{t("voice.setup.installing")}</span>
            ) : current ? (
              <Button disabled={busy} onClick={() => setAsking("local")}>
                {t("voice.setup.uninstall")}
              </Button>
            ) : (
              !setup.blocked && (
                /* act-ok: 3 install button has busy */
                <Button busy={busy} onClick={() => void act("voice.install", { model: local?.id }).catch(() => {})}>
                  {t("voice.setup.install")}
                </Button>
              )
            )}
          </Row>
          {asking === "local" && current && (
            <ConfirmInline
              body={t("voice.setup.uninstallAsk")}
              action={t("voice.setup.uninstall")}
              busy={busy}
              onCancel={() => setAsking(null)}
              onConfirm={() => {
                setAsking(null)
                /* act-ok: 3 confirm has busy */
                void act("voice.uninstall").catch(() => {})
              }}
            />
          )}
        </Group>
      )}
      {(shown === "cloud" || setup.cloud) && (
        <Group title={t("voice.setup.cloudTitle")} hint={t("voice.setup.cloudHint")}>
          <form
            className="flex flex-col gap-3 py-3"
            onSubmit={(e) => {
              e.preventDefault()
              /* act-ok: 3 cloud form has busy */
              void act("voice.configure", { backend: "cloud", baseURL, model, apiKey })
                .then(() => setFillingCloud(false))
                .catch(() => {})
              setApiKey("")
            }}
          >
            <label className={FIELD}>
              <span className={FIELD_LABEL}>{t("voice.setup.baseURL")}</span>
              <input
                className={`${INPUT} font-mono`}
                value={baseURL}
                placeholder="https://api.openai.com/v1"
                spellCheck={false}
                autoComplete="off"
                onChange={(e) => setBaseURL(e.target.value)}
              />
            </label>
            <label className={FIELD}>
              <span className={FIELD_LABEL}>{t("voice.setup.model")}</span>
              <input
                className={`${INPUT} font-mono`}
                value={model}
                placeholder="gpt-4o-mini-transcribe"
                spellCheck={false}
                autoComplete="off"
                onChange={(e) => setModel(e.target.value)}
              />
            </label>
            <label className={FIELD}>
              <span className={FIELD_LABEL}>{t("voice.setup.apiKey")}</span>
              <input
                className={`${INPUT} font-mono`}
                type="password"
                value={apiKey}
                placeholder={setup.cloud?.hasKey ? t("voice.setup.keySaved") : ""}
                autoComplete="off"
                onChange={(e) => setApiKey(e.target.value)}
              />
            </label>
            <div className={SETTINGS_ACTIONS}>
              {setup.cloud && (
                <Button disabled={busy} onClick={() => setAsking("cloud")}>
                  {t("voice.setup.forget")}
                </Button>
              )}
              <Button
                type="submit"
                busy={busy}
                disabled={!baseURL.trim() || !model.trim() || !(apiKey || setup.cloud?.hasKey)}
              >
                {t(setup.backend === "cloud" ? "voice.setup.save" : "voice.setup.saveAndUse")}
              </Button>
            </div>
          </form>
          {asking === "cloud" && (
            <ConfirmInline
              body={t("voice.setup.forgetAsk")}
              action={t("voice.setup.forget")}
              busy={busy}
              onCancel={() => setAsking(null)}
              onConfirm={() => {
                setAsking(null)
                setBaseURL("")
                setModel("")
                /* act-ok: 3 confirm has busy */
                void act("voice.forgetCloud").catch(() => {})
              }}
            />
          )}
        </Group>
      )}
      <ErrorLine className="py-3">{error}</ErrorLine>
    </>
  )
}
