import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { DIALOG_BODY, INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { errorText } from "@sma1lboy/rove-ui/dialog.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { useCallback, useEffect, useState } from "react"
import type { PublicParticipant, TaskRow } from "rove-bridge/protocol"
import { BridgeRequestError } from "../../bridge.ts"
import { t } from "../../i18n/index.ts"
import { dayClock } from "../../lib/when.ts"
import type { AppModel } from "../../model.ts"
import { useFormDraft } from "../../terminal/composer/form-draft.ts"
import { toast } from "../../ui.ts"
import { useCopied } from "../../ui/controls/copy-button.tsx"
import { DialogShell } from "../../ui/controls/dialogs.tsx"
import { RolePick } from "../../ui/controls/role-pick.tsx"
import { Pending } from "../../ui/controls/stale.tsx"
import { GUEST_RISK_BOX } from "../../ui/pages/guest.ts"
import { type ShareEntry, ShareGo, ShareLink, ShareWho } from "./share-panel.tsx"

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

interface Invited {
  readonly id: string
  readonly name: string
  readonly link: string
}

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
  const [kept, setKept] = useState<string | null>(null)
  const [invite, setInvite] = useState<Invited | null>(null)
  const [another, setAnother] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { now, patch, clear } = useFormDraft(`form/participant-invite/${task.id}`, { name: "" })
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

  const work = role === "work"
  const shown = work ? (invite?.link ?? null) : kept

  const name = now.name.trim()
  const invited = people?.participants ?? []
  const naming = invite === null || another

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
    setKept(made.link)
    return made.link
  }
  const workLink = async (): Promise<string | null> => {
    if (!naming || !name) return invite?.link ?? null
    const made = await act(
      () => client.request<CreatedInvite>("participant.invite", { taskId: task.id, name }),
      inviteErrorText,
    )
    if (!made) return null
    const one = made.participant
    setInvite({ id: one.id, name: one.name, link: made.link })
    setAnother(false)
    setPeople((cur) => cur && { ...cur, participants: [...cur.participants.filter((p) => p.id !== one.id), one] })
    clear()
    return made.link
  }
  const stopLink = () =>
    act(async () => {
      await client.request("guest.stop", { taskId: task.id })
      setShare(null)
      setKept(null)
      toast(t("guest.stopped"))
    }, shareFailed)
  const remove = (one: PublicParticipant) =>
    act(
      async () => {
        const res = await client.request<{ ended: boolean; landing: boolean }>("participant.end", { id: one.id })
        setInvite((cur) => (cur?.id === one.id ? null : cur))
        setPeople((cur) => cur && { ...cur, participants: cur.participants.filter((p) => p.id !== one.id) })
        toast(t(res.landing ? "participant.revokedLanding" : "participant.revoked", { name: one.name }))
      },
      (err) => t("participant.revokeFailed", { error: errorText(err) }),
    )
  const stopAll = () =>
    act(async () => {
      if (share) await client.request("guest.stop", { taskId: task.id })
      await Promise.all(invited.map((one) => client.request("participant.end", { id: one.id })))
      setShare(null)
      setKept(null)
      setInvite(null)
      toast(t("guest.stopped"))
      refresh()
    }, shareFailed)

  const blocked = work && people !== null && !people.offered
  const watchLabel = t(share && !kept ? "guest.remake" : "guest.copy")
  const workLabel = !naming
    ? t("share.copyFor", { name: invite?.name ?? "" })
    : t(name ? "share.copyFor" : "share.needName", { name })
  const stuck = busy || blocked || (work && (!people?.offered || (naming && !name)))
  const until = (time: string) => t("guest.until", { time: dayClock(time) })
  const entries: ShareEntry[] = [
    ...(share
      ? [
          {
            key: "watch",
            title: t("share.watchLink"),
            note: until(share.expiresAt),
            action: t("share.stop"),
            prompt: t("share.stopPrompt"),
            end: async () => (await stopLink()) !== null,
          },
        ]
      : []),
    ...invited.map((one) => ({
      key: one.id,
      title: one.name,
      note: `${t("share.work")} · ${until(one.expiresAt)}`,
      action: t("share.remove"),
      prompt: t("share.removePrompt", { name: one.name }),
      end: async () => (await remove(one)) !== null,
    })),
  ]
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
        )}
        {blocked && (
          <p className="text-meta text-muted-foreground" data-share-unsupported>
            {t("participant.unsupported", { reason: people?.reason ?? "" })}
          </p>
        )}
        <ShareLink
          link={shown}
          role={role}
          note={work && invite ? t("participant.created", { name: invite.name }) : undefined}
        >
          {work &&
            people?.offered &&
            (naming ? (
              <input
                className={`${INPUT} mb-3`}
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
            ) : (
              <div className="mb-3 flex">
                <Button variant="link" disabled={busy} onClick={() => setAnother(true)} data-share-another>
                  {t("share.another")}
                </Button>
              </div>
            ))}
          <p className="m-0 text-meta text-muted-foreground">
            {t(!work && share && !kept ? "guest.remakeHint" : "share.life")}
          </p>
        </ShareLink>
        <ShareWho entries={entries} busy={busy} onStopAll={async () => (await stopAll()) !== null} />
        {!listed && !share && <Pending rows={1} />}
        <ErrorLine>{error}</ErrorLine>
        <ShareGo role={role} label={work ? workLabel : watchLabel} disabled={stuck} done={done} onClick={go} />
      </div>
    </DialogShell>
  )
}
