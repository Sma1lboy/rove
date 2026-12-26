import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS, DIALOG_BODY, INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Fold } from "@sma1lboy/rove-ui/motion.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { useCallback, useEffect, useRef, useState } from "react"
import type { PublicParticipant, TaskRow } from "rove-bridge/protocol"
import { BridgeRequestError } from "../bridge.ts"
import { t } from "../i18n/index.ts"
import { dayClock } from "../lib/when.ts"
import type { AppModel } from "../model.ts"
import { useFormDraft } from "../terminal/composer/form-draft.ts"
import { toast } from "../ui.ts"
import { ConfirmInline } from "../ui/controls/confirm-inline.tsx"
import { CopyButton } from "../ui/controls/copy-button.tsx"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import { Pending } from "../ui/controls/stale.tsx"
import { GUEST_PARTICIPANT_LIST, GUEST_PARTICIPANT_ROW, GUEST_RISK_BOX } from "../ui/pages/guest.ts"

interface Share {
  readonly taskId: string
  readonly expiresAt: string
  readonly link?: string
}

interface ParticipantListReply {
  readonly participants: readonly PublicParticipant[]
  readonly offered: boolean
  readonly reason?: string
  readonly skipsPrompts?: true
}

interface CreatedInvite {
  readonly participant: PublicParticipant
  readonly link: string
}

type ShareMode = "guest" | "participant"

const timeOf = dayClock

function inviteErrorText(err: unknown): string {
  if (err instanceof BridgeRequestError) {
    if (err.code === "NAME_TAKEN") return t("participant.nameTaken")
    if (err.code === "PARTICIPANT_LIMIT") return t("participant.limitReached")
  }
  return t("participant.inviteFailed", { error: errorText(err) })
}

function GuestSharePanel({ model, task }: { model: AppModel; task: TaskRow }) {
  const [share, setShare] = useState<Share | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [listed, setListed] = useState(false)
  useEffect(() => {
    model.client
      .request<{ links: Share[] }>("guest.list")
      .then(
        (res) => setShare((cur) => cur ?? res.links.find((l) => l.taskId === task.id) ?? null),
        () => {},
      )
      .finally(() => setListed(true))
  }, [model, task.id])
  const run = (work: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    work()
      .catch((err) => setError(t("guest.failed", { error: errorText(err) })))
      .finally(() => setBusy(false))
  }
  const make = () => run(async () => setShare(await model.client.request<Share>("guest.share", { taskId: task.id })))
  const stop = () =>
    run(async () => {
      await model.client.request("guest.stop", { taskId: task.id })
      setShare(null)
      toast(t("guest.stopped"))
    })
  return (
    <>
      <p className="text-muted-foreground">{t("guest.lead")}</p>
      {!listed && !share && <Pending rows={2} />}
      <Fold open={Boolean(share?.link)}>
        {share?.link && (
          <input
            className={INPUT}
            readOnly
            aria-label={t("guest.copy")}
            value={share.link}
            onFocus={(e) => e.currentTarget.select()}
          />
        )}
      </Fold>
      {share && !share.link && <p>{t("guest.active")}</p>}
      {share && (
        <p className="text-meta text-muted-foreground">{t("guest.expires", { time: timeOf(share.expiresAt) })}</p>
      )}
      {share && !share.link && <p className="text-meta text-muted-foreground">{t("guest.remakeHint")}</p>}
      <ErrorLine>{error}</ErrorLine>
      <div className={ACTIONS}>
        {share && (
          <Button disabled={busy} onClick={stop}>
            {t("guest.stop")}
          </Button>
        )}
        {share?.link ? (
          <CopyButton tone="primary" label={t("guest.copy")} text={share.link}>
            {t("guest.copy")}
          </CopyButton>
        ) : (
          <Button tone="primary" disabled={busy} onClick={make}>
            {t(share ? "guest.remake" : "guest.make")}
          </Button>
        )}
      </div>
    </>
  )
}

function ParticipantSharePanel({ model, task }: { model: AppModel; task: TaskRow }) {
  const [state, setState] = useState<ParticipantListReply | null>(null)
  const [created, setCreated] = useState<CreatedInvite | null>(null)
  const [revoking, setRevoking] = useState<PublicParticipant | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { now, patch, clear } = useFormDraft(`form/participant-invite/${task.id}`, { name: "" })
  const linkField = useRef<HTMLInputElement>(null)

  const refresh = useCallback(() => {
    model.client
      .request<ParticipantListReply>("participant.list", { taskId: task.id })
      .then((res) => setState(res))
      .catch((err) => setError(t("guest.failed", { error: errorText(err) })))
  }, [model, task.id])

  useEffect(() => {
    refresh()
    return model.client.on("participants", refresh)
  }, [model, refresh])

  useEffect(() => {
    if (created) linkField.current?.focus({ preventScroll: true })
  }, [created])

  const invite = () => {
    const trimmed = now.name.trim()
    if (!trimmed || busy) return
    setBusy(true)
    setError(null)
    model.client
      .request<CreatedInvite>("participant.invite", { taskId: task.id, name: trimmed })
      .then((res) => {
        setCreated(res)
        clear()
        refresh()
      })
      .catch((err) => setError(inviteErrorText(err)))
      .finally(() => setBusy(false))
  }

  const confirmRevoke = (one: PublicParticipant) => {
    setBusy(true)
    setError(null)
    model.client
      .request<{ ended: boolean; landing: boolean }>("participant.end", { id: one.id })
      .then((res) => {
        setRevoking(null)
        if (created?.participant.id === one.id) setCreated(null)
        toast(t(res.landing ? "participant.revokedLanding" : "participant.revoked", { name: one.name }))
        refresh()
      })
      .catch((err) => setError(t("participant.revokeFailed", { error: errorText(err) })))
      .finally(() => setBusy(false))
  }

  return (
    <>
      <p className="text-muted-foreground">{t("participant.lead")}</p>
      {state?.offered && (
        <div className={GUEST_RISK_BOX} role="note" data-share-risk={state.skipsPrompts ? "skips" : "unknown"}>
          <Icon name="alert-triangle" size="md" className="mt-0.5 text-warning" />
          <div className="min-w-0">
            <strong className="block font-medium text-foreground">
              {t(state.skipsPrompts ? "participant.riskSkipsTitle" : "participant.riskUnknownTitle")}
            </strong>
            <p className="mt-0.5 mb-0 text-meta text-muted-foreground">
              {t(state.skipsPrompts ? "participant.riskSkipsBody" : "participant.riskUnknownBody")}
            </p>
          </div>
        </div>
      )}
      {state === null ? (
        <Pending rows={3} />
      ) : !state.offered ? (
        <p className="text-meta text-muted-foreground" data-share-unsupported>
          {t("participant.unsupported", { reason: state.reason ?? "" })}
        </p>
      ) : (
        <>
          <form
            className="flex items-center gap-2 w-narrow:flex-col w-narrow:items-stretch"
            onSubmit={(e) => {
              e.preventDefault()
              invite()
            }}
          >
            <input
              className={`${INPUT} min-w-0 flex-1`}
              maxLength={40}
              placeholder={t("participant.namePlaceholder")}
              aria-label={t("participant.namePlaceholder")}
              value={now.name}
              onChange={(e) => patch({ name: e.target.value })}
              data-participant-name
            />
            <Button tone="primary" size="lg" type="submit" className="flex-none" disabled={busy || !now.name.trim()}>
              {t("participant.invite")}
            </Button>
          </form>
          <Fold open={created !== null}>
            {created && (
              <div className="flex flex-col gap-2" data-participant-created>
                <p className="m-0 text-meta text-muted-foreground">
                  {t("participant.created", { name: created.participant.name })}
                </p>
                <div className="flex items-center gap-2">
                  <input
                    ref={linkField}
                    className={`${INPUT} min-w-0 flex-1`}
                    readOnly
                    aria-label={t("guest.copy")}
                    value={created.link}
                    onFocus={(e) => e.currentTarget.select()}
                  />
                  <CopyButton label={t("guest.copy")} text={created.link}>
                    {t("guest.copy")}
                  </CopyButton>
                </div>
              </div>
            )}
          </Fold>
        </>
      )}
      {state && state.participants.length > 0 && (
        <div className="flex flex-col gap-1.5" data-participant-list>
          <span className="text-meta font-medium text-muted-foreground">{t("participant.activeHeading")}</span>
          <div className={GUEST_PARTICIPANT_LIST}>
            {state.participants.map((one) => (
              <div key={one.id} className="flex flex-col" data-participant-row={one.id}>
                <div className={GUEST_PARTICIPANT_ROW}>
                  <div className="min-w-0">
                    <span className="block truncate text-body font-medium text-foreground">{one.name}</span>
                    <span className="block text-meta text-subtle-foreground">
                      {t("guest.until", { time: timeOf(one.expiresAt) })}
                    </span>
                  </div>
                  <Button
                    variant="link"
                    disabled={busy}
                    onClick={() => setRevoking((cur) => (cur?.id === one.id ? null : one))}
                  >
                    {t("participant.revoke")}
                  </Button>
                </div>
                {revoking?.id === one.id && (
                  <div className="px-3 pb-2.5">
                    <ConfirmInline
                      body={t("participant.revokePrompt", { name: one.name })}
                      action={t("participant.revokeConfirm")}
                      busy={busy}
                      onCancel={() => setRevoking(null)}
                      onConfirm={() => confirmRevoke(one)}
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      {state?.offered && state.participants.length === 0 && (
        <p className="m-0 text-meta text-subtle-foreground">{t("participant.empty")}</p>
      )}
      <ErrorLine>{error}</ErrorLine>
    </>
  )
}

export function GuestShareDialog({ model, task }: { model: AppModel; task: TaskRow }) {
  const [mode, setMode] = useState<ShareMode>("guest")
  return (
    <DialogShell title={t("guest.title")} wide keeps>
      <div>
        <Segmented<ShareMode>
          label={t("guest.modeLabel")}
          value={mode}
          picks={[
            { value: "guest", label: t("guest.modeGuest") },
            { value: "participant", label: t("guest.modeParticipant") },
          ]}
          onPick={setMode}
        />
      </div>
      <div className={DIALOG_BODY}>
        {mode === "guest" ? (
          <GuestSharePanel model={model} task={task} />
        ) : (
          <ParticipantSharePanel model={model} task={task} />
        )}
      </div>
    </DialogShell>
  )
}
