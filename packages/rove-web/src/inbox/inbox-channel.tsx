import { INBOX_ICONS, type InboxIcon, inboxIcon } from "@sma1lboy/rove-core/connectors/inbox-icons.ts"
import { useEffect, useState } from "react"
import type { TasksPayload } from "rove-bridge/protocol"
import { isBot } from "../bots/bots.ts"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { openConnectors } from "../shell/layout.ts"
import { dialog } from "../ui.ts"
import { Button } from "../ui/button.tsx"
import { CopyButton } from "../ui/copy-button.tsx"
import { DialogShell, errorText } from "../ui/dialogs.tsx"
import { ErrorLine } from "../ui/error-line.tsx"
import { CHIPS_ROW, FIELD, FIELD_LABEL, chipClass } from "../ui/form.ts"
import { Icon, type IconName } from "../ui/icon.tsx"
import { DIALOG_BODY } from "../ui/overlay.ts"
import { Select } from "../ui/select.tsx"
import { SETTINGS_INPUT, SETTINGS_NOTE } from "../ui/settings.ts"
import { ACTIONS } from "../ui/text.ts"

const c = (key: string, params?: Record<string, string | number>): string => t(`settings.connectors.${key}`, params)

export interface BoundBot {
  readonly id: string
  readonly createdAt: string
  readonly name: string | null
  readonly ready: boolean
  readonly taskId?: string | null
}

export interface ChannelRow {
  readonly id: string
  readonly createdAt: string
  readonly name: string
  readonly icon?: string | null
  readonly agent: boolean
  readonly routineId: string | null
  readonly bot?: BoundBot | null
  readonly pending?: boolean
  readonly claim?: string
  readonly issuedAt?: string | null
}

export interface Created {
  readonly id: string
  readonly name: string
  readonly token: string
  readonly url: string
  readonly recipient: string
  readonly command: string
  readonly prompt: string
  readonly bot?: BoundBot | null
}

interface Status {
  readonly features?: readonly string[]
  readonly tokens: readonly ChannelRow[]
}

export const botChoices = (payload: TasksPayload | null): { id: string; name: string; taskId: string }[] =>
  (payload?.tasks ?? [])
    .filter((task) => isBot(task) && !task.archived)
    .map((task) => ({
      id: task.repo.replace(/\\/g, "/").split("/").pop() ?? task.id,
      name: task.title || task.label,
      taskId: task.id,
    }))

export const canBind = (row: ChannelRow): boolean => !row.agent && !row.routineId

export const targetText = (row: ChannelRow): string | null =>
  row.bot ? (row.bot.ready ? c("inboxToBot", { name: row.bot.name ?? row.bot.id }) : c("inboxBotGone")) : null

export async function supports(model: AppModel, feature: "bot" | "webhook"): Promise<boolean> {
  const status = await model.client.request<Status>("inbox.status")
  return status.features?.includes(feature) === true
}

export const botsSupported = (model: AppModel) => supports(model, "bot")

export function Secret({ label, value }: { label: string; value: string }) {
  return (
    <div className={FIELD}>
      <span className={FIELD_LABEL}>{label}</span>
      <div className="flex min-w-0 items-start gap-2">
        <code className="min-w-0 flex-1 select-all break-all rounded-sm bg-inset px-2 py-1 text-meta">{value}</code>
        <CopyButton label={c("inboxCopy")} text={value}>
          {c("inboxCopy")}
        </CopyButton>
      </div>
    </div>
  )
}

export function SecretDialog({ created, onClose }: { created: Created; onClose: () => void }) {
  return (
    <DialogShell title={c("inboxCreatedTitle", { name: created.name })} wide onClose={onClose}>
      <div className={DIALOG_BODY}>
        <p className="m-0 text-warning">{c("inboxCreated")}</p>
        {created.bot && <p className={`${SETTINGS_NOTE} m-0`}>{c("inboxBindRisk")}</p>}
        <Secret label={c("inboxAddress")} value={created.url} />
        <Secret label={c("inboxKey")} value={created.recipient} />
        <Secret label={c("inboxToken")} value={created.token} />
        <Secret label={c("inboxCommand")} value={created.command} />
        <p className={`${SETTINGS_NOTE} m-0`}>{c("inboxCopyPromptNote")}</p>
        <div className={ACTIONS}>
          <CopyButton label={c("inboxCopyPrompt")} text={created.prompt}>
            {c("inboxCopyPrompt")}
          </CopyButton>
          <Button tone="primary" onClick={onClose}>
            {c("inboxDone")}
          </Button>
        </div>
      </div>
    </DialogShell>
  )
}

export function BindDialog({ model, row, onDone }: { model: AppModel; row: ChannelRow; onDone: () => void }) {
  const close = () => openConnectors("inbox")
  const bots = botChoices(model.tasks.get())
  const [pick, setPick] = useState(row.bot?.id ?? "")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      if (pick && !(await botsSupported(model))) throw new Error(c("inboxBotUnsupported"))
      const bot = bots.find((b) => b.id === pick)
      await model.client.request("inbox.tokenBind", {
        id: row.id,
        bot: bot?.id ?? null,
        ...(bot ? { botTask: bot.taskId } : {}),
        expect: seenAs(row),
      })
      onDone()
      close()
    } catch (err) {
      setError(channelError(err))
      setBusy(false)
    }
  }
  return (
    <DialogShell title={c("inboxBindTitle", { name: row.name })} onClose={close}>
      <div className={DIALOG_BODY}>
        <div className={FIELD}>
          <span className={FIELD_LABEL}>{c("inboxGoesTo")}</span>
          <Select
            label={c("inboxGoesTo")}
            value={pick}
            picks={[
              { value: "", label: c("inboxDeliverOnly") },
              ...bots.map((bot) => ({ value: bot.id, label: c("inboxStartsBot", { name: bot.name }) })),
            ]}
            onPick={setPick}
          />
        </div>
        <p className="m-0 text-warning">
          {c("inboxBindRisk")} {c("inboxBindLater")}
        </p>
        <ErrorLine className="m-0">{error}</ErrorLine>
        <div className={ACTIONS}>
          <Button onClick={close}>{t("dialog.cancel")}</Button>
          <Button tone="primary" disabled={busy || pick === (row.bot?.id ?? "")} onClick={() => void save()}>
            {c("inboxBindSave")}
          </Button>
        </div>
      </div>
    </DialogShell>
  )
}

export const seenAs = (row: ChannelRow) => ({
  createdAt: row.createdAt,
  bot: row.bot ? { id: row.bot.id, createdAt: row.bot.createdAt } : null,
  issuedAt: row.issuedAt ?? null,
})

export async function issueToken(
  model: AppModel,
  id: string,
  only: {
    readonly claim?: string
    readonly botTask?: string
    readonly pending?: boolean
    readonly expect?: ReturnType<typeof seenAs>
  } = {},
): Promise<void> {
  const created = await model.client.request<Created>("inbox.tokenIssue", { id, ...only })
  dialog.set(<SecretDialog created={created} onClose={() => dialog.set(null)} />)
}

export const channelError = (err: unknown): string => {
  const code = (err as { code?: unknown }).code
  return code === "STALE" ? c("inboxStale") : code === "NAME_TAKEN" ? c("inboxNameTaken") : errorText(err)
}

export const channelIcon = (row: { readonly icon?: string | null }): IconName => inboxIcon(row.icon)

export function IconChoices({ value, onPick }: { value: IconName; onPick: (icon: InboxIcon) => void }) {
  return (
    <div className={FIELD}>
      <span className={FIELD_LABEL}>{c("inboxIcon")}</span>
      <div className={`${CHIPS_ROW} max-sm:grid max-sm:grid-cols-4`}>
        {INBOX_ICONS.map((icon) => (
          <Button
            key={icon}
            variant="row"
            aria-pressed={value === icon}
            className={`${chipClass(value === icon)} inline-flex items-center justify-center`}
            aria-label={c(`inboxIcons.${icon}`)}
            title={c(`inboxIcons.${icon}`)}
            onClick={() => onPick(icon)}
          >
            <Icon name={icon} size="md" />
          </Button>
        ))}
      </div>
    </div>
  )
}

function EditDialog({ model, row, onDone }: { model: AppModel; row: ChannelRow; onDone: () => void }) {
  const [name, setName] = useState(row.name)
  const [icon, setIcon] = useState<InboxIcon>(inboxIcon(row.icon))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const close = () => dialog.set(null)
  const save = async () => {
    const edit = {
      ...(name.trim() !== row.name ? { name: name.trim() } : {}),
      ...(icon !== inboxIcon(row.icon) ? { icon: icon === "inbox" ? null : icon } : {}),
    }
    if (Object.keys(edit).length === 0) return close()
    setBusy(true)
    setError(null)
    try {
      await model.client.request("inbox.tokenEdit", {
        id: row.id,
        ...edit,
        expect: { createdAt: row.createdAt, name: row.name, icon: row.icon ?? null },
      })
      onDone()
      close()
    } catch (err) {
      setError(channelError(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <DialogShell title={c("inboxEdit", { name: row.name })} onClose={close}>
      <form
        className={DIALOG_BODY}
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim()) void save()
        }}
      >
        <label className={FIELD}>
          <span className={FIELD_LABEL}>{c("inboxName")}</span>
          <input className={SETTINGS_INPUT} spellCheck={false} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <IconChoices value={icon} onPick={setIcon} />
        <ErrorLine className="m-0">{error}</ErrorLine>
        <div className={ACTIONS}>
          <Button onClick={close}>{t("dialog.cancel")}</Button>
          <Button type="submit" tone="primary" disabled={busy || !name.trim()}>
            {t("dialog.save")}
          </Button>
        </div>
      </form>
    </DialogShell>
  )
}

export function EditButton({ model, row, onDone }: { model: AppModel; row: ChannelRow; onDone: () => void }) {
  return (
    <Button
      variant="icon"
      className="-my-1.5 flex-none self-center"
      aria-label={c("inboxEdit", { name: row.name })}
      title={c("inboxEdit", { name: row.name })}
      onClick={() => dialog.set(<EditDialog model={model} row={row} onDone={onDone} />)}
    >
      <Icon name="edit" size="sm" />
    </Button>
  )
}

const claimRefused = (err: unknown): string => {
  const code = (err as { code?: unknown }).code
  return code === "ALREADY_CLAIMED"
    ? c("inboxClaimDone")
    : code === "TOKEN_NOT_FOUND" || code === "STALE"
      ? c("inboxClaimGone")
      : errorText(err)
}

type Claim = { state: "loading" } | { state: "ready"; row: ChannelRow } | { state: "refused"; why: string }

export function ClaimDialog({ model, link, taskId }: { model: AppModel; link: string; taskId?: string }) {
  const [tokenId = "", claim = ""] = link.split(".")
  const [view, setView] = useState<Claim>({ state: "loading" })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const close = () => dialog.set(null)
  useEffect(() => {
    model.client.request<Status>("inbox.status").then(
      (status) => {
        const row = status.tokens.find((token) => token.id === tokenId)
        if (!row) return setView({ state: "refused", why: c("inboxClaimGone") })
        if (!row.pending || row.claim !== claim) return setView({ state: "refused", why: c("inboxClaimDone") })
        if (!row.bot?.ready || row.bot.taskId !== taskId)
          return setView({ state: "refused", why: c("inboxClaimOther") })
        setView({ state: "ready", row })
      },
      (err: unknown) => setView({ state: "refused", why: errorText(err) }),
    )
  }, [model, tokenId, claim, taskId])
  const name = view.state === "ready" ? view.row.name : tokenId
  return (
    <DialogShell title={c("inboxClaimTitle", { name })} onClose={close}>
      <div className={DIALOG_BODY}>
        {view.state === "ready" && (
          <>
            <p className="m-0">{c("inboxClaimBody", { bot: view.row.bot?.name ?? "" })}</p>
            <p className="m-0 text-warning">{c("inboxBindRisk")}</p>
          </>
        )}
        {view.state === "refused" && <p className="m-0">{view.why}</p>}
        <ErrorLine className="m-0">{error}</ErrorLine>
        <div className={ACTIONS}>
          <Button onClick={close}>{t("dialog.cancel")}</Button>
          {view.state === "ready" && (
            <Button
              tone="primary"
              disabled={busy}
              onClick={() => {
                setBusy(true)
                issueToken(model, tokenId, { claim, botTask: taskId }).catch((err: unknown) => {
                  setError(claimRefused(err))
                  setBusy(false)
                })
              }}
            >
              {c("inboxIssue")}
            </Button>
          )}
        </div>
      </div>
    </DialogShell>
  )
}
