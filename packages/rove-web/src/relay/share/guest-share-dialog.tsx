import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS, DIALOG_BODY, INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Fold } from "@sma1lboy/rove-ui/motion.tsx"
import { useCallback, useEffect, useRef, useState } from "react"
import type { PublicParticipant, TaskRow } from "rove-bridge/protocol"
import { BridgeRequestError } from "../../bridge.ts"
import { t } from "../../i18n/index.ts"
import { dayClock } from "../../lib/when.ts"
import type { AppModel } from "../../model.ts"
import { useFormDraft } from "../../terminal/composer/form-draft.ts"
import { toast } from "../../ui.ts"
import { ConfirmInline } from "../../ui/controls/confirm-inline.tsx"
import { CopiedLabel, CopiedNote, useCopied } from "../../ui/controls/copy-button.tsx"
import { DialogShell } from "../../ui/controls/dialogs.tsx"
import { RolePick } from "../../ui/controls/role-pick.tsx"
import { Pending } from "../../ui/controls/stale.tsx"
import { GUEST_PARTICIPANT_LIST, GUEST_PARTICIPANT_ROW, GUEST_RISK_BOX } from "../../ui/pages/guest.ts"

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

type Role = "watch" | "work"

interface Fresh {
  readonly role: Role
  readonly link: string
  readonly name?: string
}

type Asking = { readonly kind: "all" } | { readonly kind: "one"; readonly who: PublicParticipant }

function inviteErrorText(err: unknown): string {
  if (err instanceof BridgeRequestError) {
    if (err.code === "NAME_TAKEN") return t("participant.nameTaken")
    if (err.code === "PARTICIPANT_LIMIT") return t("participant.limitReached")
  }
  return t("participant.inviteFailed", { error: errorText(err) })
}

export function GuestShareDialog({ model, task }: { model: AppModel; task: TaskRow }) {
  const [role, setRole] = useState<Role>("watch")
  const [share, setShare] = useState<Share | null>(null)
  const [listed, setListed] = useState(false)
  const [people, setPeople] = useState<ParticipantListReply | null>(null)
  const [fresh, setFresh] = useState<Fresh | null>(null)
  const [asking, setAsking] = useState<Asking | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { now, patch, clear } = useFormDraft(`form/participant-invite/${task.id}`, { name: "" })
  const linkField = useRef<HTMLInputElement>(null)
  const { done, copy } = useCopied()
  const { client } = model

  const refresh = useCallback(() => {
    client
      .request<ParticipantListReply>("participant.list", { taskId: task.id })
      .then(setPeople)
      .catch((err) => setError(t("guest.failed", { error: errorText(err) })))
  }, [client, task.id])

  useEffect(() => {
    client
      .request<{ links: Share[] }>("guest.list")
      .then(
        (res) => setShare((cur) => cur ?? res.links.find((l) => l.taskId === task.id) ?? null),
        () => {},
      )
      .finally(() => setListed(true))
    refresh()
    return client.on("participants", refresh)
  }, [client, task.id, refresh])

  useEffect(() => {
    if (fresh) linkField.current?.focus({ preventScroll: true })
  }, [fresh])

  const name = now.name.trim()
  const invited = people?.participants ?? []
  const work = role === "work"
  const kept = fresh?.role === "watch" ? fresh.link : null
  const keptWork = fresh?.role === "work" ? fresh.link : null

  const act = async <T,>(job: () => Promise<T>, failed: (err: unknown) => string): Promise<T | null> => {
    setBusy(true)
    setError(null)
    try {
      return await job()
    } catch (err) {
      setError(failed(err))
      return null
    } finally {
      setBusy(false)
    }
  }
  const shareFailed = (err: unknown) => t("guest.failed", { error: errorText(err) })

  const watchLink = async (): Promise<string | null> => {
    if (kept) return kept
    const made = await act(() => client.request<Share>("guest.share", { taskId: task.id }), shareFailed)
    if (!made?.link) return null
    setShare(made)
    setFresh({ role: "watch", link: made.link })
    return made.link
  }
  const workLink = async (): Promise<string | null> => {
    if (!name) return keptWork
    const invite = await act(
      () => client.request<CreatedInvite>("participant.invite", { taskId: task.id, name }),
      inviteErrorText,
    )
    if (!invite) return null
    setFresh({ role: "work", link: invite.link, name: invite.participant.name })
    clear()
    refresh()
    return invite.link
  }
  const stopLink = () =>
    act(async () => {
      await client.request("guest.stop", { taskId: task.id })
      setShare(null)
      setFresh((cur) => (cur?.role === "watch" ? null : cur))
      toast(t("guest.stopped"))
    }, shareFailed)
  const remove = (one: PublicParticipant) =>
    act(
      async () => {
        const res = await client.request<{ ended: boolean; landing: boolean }>("participant.end", { id: one.id })
        setAsking(null)
        setFresh((cur) => (cur?.role === "work" && cur.name === one.name ? null : cur))
        toast(t(res.landing ? "participant.revokedLanding" : "participant.revoked", { name: one.name }))
        refresh()
      },
      (err) => t("participant.revokeFailed", { error: errorText(err) }),
    )
  const stopAll = () =>
    act(async () => {
      if (share) await client.request("guest.stop", { taskId: task.id })
      await Promise.all(invited.map((one) => client.request("participant.end", { id: one.id })))
      setShare(null)
      setFresh(null)
      setAsking(null)
      toast(t("guest.stopped"))
      refresh()
    }, shareFailed)

  const blocked = work && people !== null && !people.offered
  const watchLabel = t(share && !kept ? "guest.remake" : "guest.copy")
  const workLabel = name ? t("share.copyFor", { name }) : t(keptWork ? "guest.copy" : "share.needName")
  const shown = fresh?.role === role ? fresh : null
  const stuck = busy || blocked || (work && (!people?.offered || !(name || keptWork)))
  const go = () => {
    if (!stuck) void copy(work ? workLink : watchLink)
  }

  return (
    <DialogShell title={t("guest.title")} wide keeps>
      <div className={DIALOG_BODY}>
        <RolePick<Role>
          label={t("share.roleLabel")}
          value={role}
          onChange={setRole}
          choices={[
            { id: "watch", label: t("share.watch"), note: t("share.watchSession") },
            { id: "work", label: t("share.work"), note: t("share.workSession") },
          ]}
        />
        {work && people === null && <Pending rows={2} />}
        {work && people?.offered && (
          <>
            <div className={GUEST_RISK_BOX} role="note" data-share-risk={people.skipsPrompts ? "skips" : "unknown"}>
              <Icon name="alert-triangle" size="md" className="mt-0.5 text-warning" />
              <div className="min-w-0">
                <strong className="block font-medium text-foreground">
                  {t(people.skipsPrompts ? "participant.riskSkipsTitle" : "participant.riskUnknownTitle")}
                </strong>
                <p className="mt-0.5 mb-0 text-meta text-muted-foreground">
                  {t(people.skipsPrompts ? "participant.riskSkipsBody" : "participant.riskUnknownBody")}
                </p>
              </div>
            </div>
            <input
              className={INPUT}
              maxLength={40}
              placeholder={t("participant.namePlaceholder")}
              aria-label={t("participant.namePlaceholder")}
              value={now.name}
              onChange={(e) => patch({ name: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) go()
              }}
              data-participant-name
            />
          </>
        )}
        {blocked && (
          <p className="text-meta text-muted-foreground" data-share-unsupported>
            {t("participant.unsupported", { reason: people?.reason ?? "" })}
          </p>
        )}
        <div>
          <Fold open={shown !== null}>
            {shown && (
              <div className="flex flex-col gap-2 pb-3" data-share-created={shown.role}>
                {shown.name && (
                  <p className="m-0 text-meta text-muted-foreground">
                    {t("participant.created", { name: shown.name })}
                  </p>
                )}
                <input
                  ref={linkField}
                  className={INPUT}
                  readOnly
                  aria-label={t("guest.copy")}
                  value={shown.link}
                  onFocus={(e) => e.currentTarget.select()}
                />
              </div>
            )}
          </Fold>
          <p className="m-0 text-meta text-muted-foreground">
            {t(!work && share && !kept ? "guest.remakeHint" : "share.life")}
          </p>
        </div>
        {(share || invited.length > 0) && (
          <div className="flex flex-col gap-1.5" data-share-people>
            <span className="text-meta font-medium text-muted-foreground">{t("share.who")}</span>
            <div className={GUEST_PARTICIPANT_LIST}>
              {share && (
                <div className={GUEST_PARTICIPANT_ROW} data-share-row="watch">
                  <div className="min-w-0">
                    <span className="block truncate text-body font-medium text-foreground">{t("share.watchLink")}</span>
                    <span className="block text-meta text-subtle-foreground">
                      {t("guest.until", { time: dayClock(share.expiresAt) })}
                    </span>
                  </div>
                  <Button variant="link" disabled={busy} onClick={() => void stopLink()}>
                    {t("share.stop")}
                  </Button>
                </div>
              )}
              {invited.map((one) => {
                const open = asking?.kind === "one" && asking.who.id === one.id
                return (
                  <div key={one.id} className="flex flex-col" data-participant-row={one.id}>
                    <div className={GUEST_PARTICIPANT_ROW}>
                      <div className="min-w-0">
                        <span className="block truncate text-body font-medium text-foreground">{one.name}</span>
                        <span className="block text-meta text-subtle-foreground">
                          {t("share.work")} · {t("guest.until", { time: dayClock(one.expiresAt) })}
                        </span>
                      </div>
                      <Button
                        variant="link"
                        disabled={busy}
                        onClick={() => setAsking(open ? null : { kind: "one", who: one })}
                      >
                        {t("share.remove")}
                      </Button>
                    </div>
                    {open && (
                      <div className="px-3 pb-2.5">
                        <ConfirmInline
                          body={t("share.removePrompt", { name: one.name })}
                          action={t("share.remove")}
                          busy={busy}
                          onCancel={() => setAsking(null)}
                          onConfirm={() => void remove(one)}
                        />
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
            {invited.length + (share ? 1 : 0) > 1 &&
              (asking?.kind === "all" ? (
                <ConfirmInline
                  body={t("share.stopAllPrompt")}
                  action={t("share.stopAll")}
                  busy={busy}
                  onCancel={() => setAsking(null)}
                  onConfirm={() => void stopAll()}
                />
              ) : (
                <div className="flex justify-end">
                  <Button variant="link" disabled={busy} onClick={() => setAsking({ kind: "all" })}>
                    {t("share.stopAll")}
                  </Button>
                </div>
              ))}
          </div>
        )}
        {!listed && !share && <Pending rows={1} />}
        <ErrorLine>{error}</ErrorLine>
        <div className={ACTIONS}>
          <Button
            tone="primary"
            title={work ? workLabel : watchLabel}
            disabled={stuck}
            data-share-go={role}
            data-copied={done ? "" : undefined}
            onClick={go}
          >
            <CopiedLabel done={done}>{work ? workLabel : watchLabel}</CopiedLabel>
          </Button>
          <CopiedNote done={done} />
        </div>
      </div>
    </DialogShell>
  )
}
