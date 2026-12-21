import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS, DIALOG_BODY } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { SETTINGS_NOTE } from "@sma1lboy/rove-ui/settings-recipes.ts"
import { useState } from "react"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { dialog, toast } from "../ui.ts"
import { ConfirmInline } from "../ui/controls/confirm-inline.tsx"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import { CHIPS_ROW, FIELD, FIELD_LABEL, chipClass } from "../ui/controls/form.ts"
import { type BoundBot, Secret, channelError } from "./inbox-channel.tsx"

const c = (key: string, params?: Record<string, string | number>): string => t(`settings.connectors.${key}`, params)

export type WebhookMode = "json" | "github"

export interface WebhookView {
  readonly mode: WebhookMode
  readonly since: string
}

export interface WebhookMade {
  readonly name: string
  readonly webhook: WebhookView | null
  readonly webhookUrl: string
  readonly webhookSecret?: string
  readonly bot?: BoundBot | null
}

interface WebhookRow {
  readonly id: string
  readonly createdAt: string
  readonly name: string
  readonly agent: boolean
  readonly routineId: string | null
  readonly bot?: BoundBot | null
  readonly webhook?: WebhookView | null
}

export const recentText = (d: { readonly accepted: boolean; readonly reason: string }): string =>
  d.accepted
    ? c(d.reason === "sent_to_bot" ? "inboxSentToBot" : d.reason === "handing_off" ? "hookHandingOff" : "inboxAccepted")
    : c("inboxRefused", { reason: d.reason })

export function ModeChoices({
  value,
  onPick,
  token,
}: {
  value: WebhookMode | ""
  onPick: (mode: WebhookMode | "") => void
  token?: boolean
}) {
  const modes: (WebhookMode | "")[] = token ? ["", "json", "github"] : ["json", "github"]
  return (
    <div className={FIELD}>
      <span className={FIELD_LABEL}>{c("hookReceives")}</span>
      <div className={CHIPS_ROW}>
        {modes.map((mode) => (
          <Button
            key={mode || "token"}
            variant="row"
            aria-pressed={value === mode}
            className={chipClass(value === mode)}
            onClick={() => onPick(mode)}
          >
            {c(`hookMode.${mode || "token"}`)}
          </Button>
        ))}
      </div>
      <p className={`${SETTINGS_NOTE} m-0`}>{c(`hookModeNote.${value || "token"}`)}</p>
    </div>
  )
}

export function WebhookSecretDialog({ made, onClose }: { made: WebhookMade; onClose: () => void }) {
  const github = made.webhook?.mode === "github"
  return (
    <DialogShell title={c("hookMadeTitle", { name: made.name })} wide onClose={onClose}>
      <div className={DIALOG_BODY}>
        <p className="m-0 text-warning">{c(github ? "hookMadeGithub" : "hookMadeJson")}</p>
        <Secret label={c("hookUrl")} value={made.webhookUrl} />
        {made.webhookSecret && <Secret label={c("hookSecret")} value={made.webhookSecret} />}
        <p className={`${SETTINGS_NOTE} m-0`}>{c(github ? "hookHowGithub" : "hookHowJson")}</p>
        <p className={`${SETTINGS_NOTE} m-0`}>{c("hookLimits")}</p>
        <div className={ACTIONS}>
          <Button tone="primary" onClick={onClose}>
            {c("inboxDone")}
          </Button>
        </div>
      </div>
    </DialogShell>
  )
}

const agentOnly = (row: WebhookRow): boolean => row.agent && !row.routineId && !row.bot

const expectOf = (row: WebhookRow) => ({ createdAt: row.createdAt, since: row.webhook?.since ?? null })

function TurnOnDialog({ model, row, onDone }: { model: AppModel; row: WebhookRow; onDone: () => void }) {
  const [mode, setMode] = useState<WebhookMode>("github")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const close = () => dialog.set(null)
  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      const made = await model.client.request<WebhookMade>("inbox.tokenWebhook", {
        id: row.id,
        op: "on",
        mode,
        expect: expectOf(row),
      })
      onDone()
      dialog.set(<WebhookSecretDialog made={made} onClose={close} />)
    } catch (err) {
      setError(channelError(err))
      setBusy(false)
    }
  }
  return (
    <DialogShell title={c("hookOnTitle", { name: row.name })} onClose={close}>
      <div className={DIALOG_BODY}>
        <ModeChoices value={mode} onPick={(m) => m && setMode(m)} />
        {agentOnly(row) && <p className="m-0 text-warning">{c("hookNeverAgent")}</p>}
        <ErrorLine className="m-0">{error}</ErrorLine>
        <div className={ACTIONS}>
          <Button onClick={close}>{t("dialog.cancel")}</Button>
          <Button tone="primary" disabled={busy} onClick={() => void save()}>
            {c("hookOn")}
          </Button>
        </div>
      </div>
    </DialogShell>
  )
}

export function WebhookControls({
  model,
  row,
  onDone,
}: {
  model: AppModel
  row: WebhookRow
  onDone: () => void
}) {
  const [confirm, setConfirm] = useState<"rotate" | "off" | null>(null)
  const [busy, setBusy] = useState(false)
  const hook = row.webhook ?? null
  const edit = async (op: "rotate" | "off") => {
    setBusy(true)
    try {
      const made = await model.client.request<WebhookMade>("inbox.tokenWebhook", {
        id: row.id,
        op,
        expect: expectOf(row),
      })
      if (op === "rotate") dialog.set(<WebhookSecretDialog made={made} onClose={() => dialog.set(null)} />)
      setConfirm(null)
    } catch (err) {
      setConfirm(null)
      toast(channelError(err), "error")
    } finally {
      setBusy(false)
      onDone()
    }
  }
  const actions = hook ? (
    <>
      <Button disabled={busy} onClick={() => setConfirm("rotate")}>
        {c("hookRotate")}
      </Button>
      <Button disabled={busy} onClick={() => setConfirm("off")}>
        {c("hookOff")}
      </Button>
    </>
  ) : (
    <Button disabled={busy} onClick={() => dialog.set(<TurnOnDialog model={model} row={row} onDone={onDone} />)}>
      {c("hookOn")}
    </Button>
  )
  return (
    <>
      <span className={hook ? "" : "text-muted-foreground"}>{c(`hookState.${hook?.mode ?? "off"}`)}</span>
      {actions}
      {hook && agentOnly(row) && <span className={`${SETTINGS_NOTE} basis-full`}>{c("hookNeverAgent")}</span>}
      {confirm && (
        <div className="basis-full">
          <ConfirmInline
            body={c(confirm === "rotate" ? "hookRotateBody" : "hookOffBody")}
            action={c(confirm === "rotate" ? "hookRotate" : "hookOff")}
            busy={busy}
            onCancel={() => setConfirm(null)}
            onConfirm={() => void edit(confirm)}
          />
        </div>
      )}
    </>
  )
}
