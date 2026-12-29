import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { DIALOG_BODY } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { useState } from "react"
import type { DocFollowWhy, DocSession } from "rove-bridge/protocol"
import { t, useLocale } from "../../i18n/index.ts"
import { useRemembered } from "../../lib/remembered.ts"
import type { AppModel } from "../../model.ts"
import { type MenuItem, dialog, toast } from "../../ui.ts"
import { DialogShell } from "../../ui/controls/dialogs.tsx"
import { DocTool } from "../../ui/controls/doc-bar.tsx"
import { SectionPending } from "../../ui/controls/stale.tsx"
import { HINT } from "../../ui/controls/text.ts"
import { docErrorText } from "../doc-source.ts"

const POLL_MS = 5000

type Session = Pick<DocSession, "taskId" | "tabId">

export const sessionName = ({ title, tab }: DocSession): string => (tab ? `${title} · ${tab}` : title)

export function useDocSessions(model: AppModel, taskId: string, name: string, poll: boolean) {
  const read = useRemembered<{ sessions: readonly DocSession[] }>(
    model,
    "doc.follows",
    { taskId, name },
    { poll: poll ? POLL_MS : undefined },
  )
  return { ...read, sessions: read.value?.sessions }
}

export const followDoc = (
  model: AppModel,
  { taskId, tabId }: Session,
  name: string,
  how: { readonly why?: DocFollowWhy; readonly on?: boolean },
): Promise<unknown> => model.client.request("doc.follow", { taskId, tabId, name, ...how }) // act-ok: 3 follower button has busy

function Follower(props: {
  model: AppModel
  name: string
  session: DocSession
  changed: () => void
  onError: (text: string | null) => void
}) {
  const { model, name, session, changed, onError } = props
  const [busy, setBusy] = useState(false)
  const { follow, taskId, tabId } = session
  if (!follow) return null
  const act = async (run: () => Promise<unknown>) => {
    setBusy(true)
    onError(null)
    try {
      await run()
    } catch (err) {
      onError(docErrorText(err))
    }
    setBusy(false)
    changed()
  }
  const tell = async () => {
    type Told = { delivered?: boolean; queued?: boolean; nothing?: boolean; reason?: string }
    /* act-ok: 3 tell button has busy */
    const told = await model.client.request<Told>("doc.tell", { taskId, tabId, name })
    if (told.nothing) return toast(t("docFollow.knows"))
    if (!told.delivered && !told.queued) throw new Error(t("layout.composerNotSent", { reason: told.reason ?? "" }))
    toast(t("docFollow.told", { session: sessionName(session) }))
  }
  const about = follow.on ? t(`docFollow.why.${follow.why}`) : t("docFollow.off")
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2" data-follower={`${taskId}::${tabId}`}>
      <div className="min-w-0 flex-1 basis-48">
        <p className="m-0 truncate text-ink">{sessionName(session)}</p>
        <p className={`m-0 ${HINT}`}>{follow.behind ? `${about} · ${t("docFollow.behind")}` : about}</p>
      </div>
      <div className="flex flex-none gap-2">
        {follow.behind && (
          <Button size="sm" busy={busy} onClick={() => void act(tell)}>
            {t("docFollow.tell")}
          </Button>
        )}
        <Button
          size="sm"
          busy={busy}
          onClick={() => void act(() => followDoc(model, session, name, { on: !follow.on }))}
        >
          {t(follow.on ? "docFollow.stop" : "docFollow.start")}
        </Button>
      </div>
    </li>
  )
}

function FollowersDialog({ model, taskId, name }: { model: AppModel; taskId: string; name: string }) {
  useLocale()
  const { sessions, failed, error, reload } = useDocSessions(model, taskId, name, true)
  const [wrong, setWrong] = useState<string | null>(null)
  const following = sessions?.filter((row) => row.follow)
  return (
    <DialogShell title={t("docFollow.title", { name })} keeps>
      <div className={DIALOG_BODY}>
        <p className={`m-0 ${HINT}`}>{t("docFollow.hint")}</p>
        <ErrorLine>{wrong}</ErrorLine>
        {!following ? (
          <SectionPending failed={failed} error={error} rows={3} onRetry={reload} />
        ) : following.length === 0 ? (
          <p className={HINT}>{t("docFollow.empty")}</p>
        ) : (
          <ul className="m-0 list-none p-0 text-body">
            {following.map((session) => (
              <Follower
                key={`${session.taskId}::${session.tabId}`}
                model={model}
                name={name}
                session={session}
                changed={reload}
                onError={setWrong}
              />
            ))}
          </ul>
        )}
      </div>
    </DialogShell>
  )
}

interface Following {
  readonly model: AppModel
  readonly taskId: string
  readonly name: string
  readonly sessions: readonly DocSession[] | undefined
}

const openFollowers = ({ model, taskId, name }: Following) =>
  dialog.set(<FollowersDialog model={model} taskId={taskId} name={name} />)

export function followersItem(props: Following): MenuItem[] {
  if (!props.sessions?.some((row) => row.follow)) return []
  const count = props.sessions.filter((row) => row.follow?.on).length
  return [{ label: t("docFollow.count", { count }), section: "message", run: () => openFollowers(props) }]
}

export function FollowersButton(props: Following) {
  const following = props.sessions?.filter((row) => row.follow?.on) ?? []
  if (!props.sessions?.some((row) => row.follow)) return null
  const label = t("docFollow.count", { count: following.length })
  return (
    <DocTool
      look="words"
      icon="eye"
      label={label}
      text={String(following.length)}
      aria-current={following.some((row) => row.follow?.behind) || undefined}
      onClick={() => openFollowers(props)}
    />
  )
}
