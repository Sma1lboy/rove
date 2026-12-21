import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS, DIALOG_BODY } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { useEffect, useState } from "react"
import { t } from "../i18n/index.ts"
import { lastReply, requestRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import type { RoutinesReply } from "../routines/routines-data.ts"
import { openConnectors } from "../shell/layout.ts"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import { FIELD, FIELD_LABEL } from "../ui/controls/form.ts"
import { Select } from "../ui/controls/select.tsx"
import { SETTINGS_INPUT } from "../ui/pages/settings.ts"
import { IconChoices, type IconPick, iconEdit } from "./channel-mark.tsx"
import { type Created, SecretDialog, botChoices, botsSupported, channelError, supports } from "./inbox-channel.tsx"
import { ModeChoices, type WebhookMade, type WebhookMode, WebhookSecretDialog } from "./inbox-webhook.tsx"

const c = (key: string, params?: Record<string, string | number>): string => t(`settings.connectors.${key}`, params)

const RATES = ["1/m", "10/m", "1/s", "2/s", "5/s"] as const
const EXPIRES = ["", "7d", "30d", "90d"] as const

const backToSettings = () => () => openConnectors("inbox")

export function NewTokenDialog({ model }: { model: AppModel }) {
  const { client } = model
  const close = backToSettings()
  const [routines, setRoutines] = useState(
    () => lastReply<RoutinesReply>(client, "routine.list")?.automations.filter((a) => !a.script) ?? null,
  )
  const [name, setName] = useState("")
  const [pick, setPick] = useState<IconPick>({ icon: "inbox" })
  const [starts, setStarts] = useState("")
  const [rate, setRate] = useState<string>("2/s")
  const [burst, setBurst] = useState("5")
  const [expires, setExpires] = useState<string>("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [created, setCreated] = useState<Created | WebhookMade | null>(null)
  const [hook, setHook] = useState<WebhookMode | "">("")
  const bots = botChoices(model.tasks.get())
  useEffect(() => {
    requestRemembered<RoutinesReply>(client, "routine.list").then(
      (reply) => setRoutines(reply.automations.filter((a) => !a.script)),
      () => setRoutines((now) => now ?? []),
    )
  }, [client])

  const create = async () => {
    setBusy(true)
    setError(null)
    try {
      const bot = starts.startsWith("bot:") ? starts.slice(4) : null
      if (bot && !(await botsSupported(model))) throw new Error(c("inboxBotUnsupported"))
      if (hook && !(await supports(model, "webhook"))) throw new Error(c("hookUnsupported"))
      if (pick.logo && !(await supports(model, "logo"))) throw new Error(c("inboxLogoUnsupported"))
      const made = await client.request<Created | WebhookMade>("inbox.tokenAdd", {
        name: name.trim(),
        ...(hook ? { webhook: hook } : {}),
        ...iconEdit(pick, null),
        ...(bot
          ? { bot, botTask: bots.find((b) => b.id === bot)?.taskId }
          : starts === "agent"
            ? { agent: true }
            : starts
              ? { to: `routine:${starts}` }
              : {}),
        rate,
        burst: Number(burst),
        ...(expires ? { expires } : {}),
      })
      if (bot && made.bot?.id !== bot) throw new Error(c("inboxBotUnsupported"))
      setCreated(made)
    } catch (err) {
      setError(channelError(err))
    } finally {
      setBusy(false)
    }
  }

  if (created)
    return "webhookUrl" in created ? (
      <WebhookSecretDialog made={created} onClose={close} />
    ) : (
      <SecretDialog created={created} onClose={close} />
    )

  return (
    <DialogShell title={c("inboxDialogTitle")} onClose={close}>
      <form
        className={DIALOG_BODY}
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim() && !pick.reading) void create()
        }}
      >
        <label className={FIELD}>
          <span className={FIELD_LABEL}>{c("inboxName")}</span>
          <input
            className={SETTINGS_INPUT}
            // biome-ignore lint/a11y/noAutofocus: the dialog's first field
            autoFocus
            spellCheck={false}
            placeholder="Grok Bot"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <IconChoices model={model} value={pick} onPick={setPick} />
        <ModeChoices
          token
          value={hook}
          onPick={(m) => {
            setHook(m)
            if (m && starts === "agent") setStarts("")
          }}
        />
        <div className={FIELD}>
          <span className={FIELD_LABEL}>{c("inboxPickRoutine")}</span>
          <Select
            label={c("inboxPickRoutine")}
            value={starts}
            picks={[
              { value: "", label: c("inboxDeliverOnly") },
              ...(hook ? [] : [{ value: "agent", label: c("inboxStartsAgent") }]),
              ...bots.map((bot) => ({ value: `bot:${bot.id}`, label: c("inboxStartsBot", { name: bot.name }) })),
              ...(routines ?? []).map((a) => ({ value: a.id, label: c("inboxStartsRoutine", { name: a.name }) })),
            ]}
            onPick={setStarts}
          />
        </div>
        {starts.startsWith("bot:") && <p className="m-0 text-warning">{c(hook ? "hookBindRisk" : "inboxBindRisk")}</p>}
        <div className="flex flex-wrap gap-4">
          <div className={FIELD}>
            <span className={FIELD_LABEL}>{c("inboxRate")}</span>
            <Select
              label={c("inboxRate")}
              value={rate}
              picks={RATES.map((r) => ({ value: r, label: r }))}
              onPick={setRate}
            />
          </div>
          <label className={FIELD}>
            <span className={FIELD_LABEL}>{c("inboxBurst")}</span>
            <input
              className={`${SETTINGS_INPUT} w-20`}
              inputMode="numeric"
              value={burst}
              onChange={(e) => setBurst(e.target.value.replace(/\D/g, ""))}
            />
          </label>
          <div className={FIELD}>
            <span className={FIELD_LABEL}>{c("inboxExpiry")}</span>
            <Select
              label={c("inboxExpiry")}
              value={expires}
              picks={EXPIRES.map((e) => ({
                value: e,
                label: e ? c("inboxExpiryDays", { days: Number.parseInt(e, 10) }) : c("inboxExpiryNever"),
              }))}
              onPick={setExpires}
            />
          </div>
        </div>
        <ErrorLine className="m-0">{error}</ErrorLine>
        <div className={ACTIONS}>
          <Button onClick={close}>{t("dialog.cancel")}</Button>
          <Button type="submit" tone="primary" disabled={busy || !name.trim() || pick.reading}>
            {c("inboxCreate")}
          </Button>
        </div>
      </form>
    </DialogShell>
  )
}
