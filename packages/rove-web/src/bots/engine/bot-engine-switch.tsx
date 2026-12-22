import { useEffect, useState } from "react"
import { t } from "../../i18n/index.ts"
import { dayClock } from "../../lib/when.ts"
import type { AppModel } from "../../model.ts"
import { ChoiceMenu } from "../../new-session/new-session-menus.tsx"
import { dialog, toast } from "../../ui.ts"
import { MENU_NOTE } from "../../ui/chat/composer.ts"
import { ConfirmDialog } from "../../ui/controls/dialogs.tsx"

interface Target {
  readonly taskId: string
  readonly tabId: string
}

export function confirmBotSwitch(
  model: AppModel,
  target: Target,
  pick: { readonly engine: string; readonly model?: string; readonly name: string; readonly from: string },
  before?: () => void,
): void {
  dialog.set(
    <ConfirmDialog
      tone="primary"
      title={t("bots.switchTitle", { engine: pick.name })}
      body={t("bots.switchBody", { engine: pick.name, from: pick.from })}
      confirmLabel={t("bots.switchConfirm")}
      onConfirm={async () => {
        before?.()
        await model.client.request("bots.setEngine", {
          ...target,
          engine: pick.engine,
          ...(pick.model ? { model: pick.model } : {}),
        })
        toast(t("bots.engineSwitched", { engine: pick.name }))
      }}
    />,
  )
}

type Blocked = "ambiguous" | "unsupported" | "model"

export interface PastSession {
  readonly sessionId: string
  readonly engine: string
  readonly at: number
  readonly said: string
  readonly current: boolean
  readonly blocked?: Blocked
}

const WHY: Record<Blocked, string> = {
  model: "bots.sessionModel",
  ambiguous: "bots.sessionAmbiguous",
  unsupported: "bots.sessionUnsupported",
}

export function BotSessionsMenu(props: {
  model: AppModel
  target: Target
  name: (engine: string) => string
  onBack: () => void
  onDone: () => void
}) {
  const { model, name } = props
  const { taskId, tabId } = props.target
  const [sessions, setSessions] = useState<readonly PastSession[] | null>(null)
  useEffect(() => {
    let live = true
    model.client
      .request<{ sessions: PastSession[] }>("bots.sessions" as never, { taskId, tabId })
      .then((got) => live && setSessions(got.sessions))
      .catch((err) => {
        if (live) setSessions([])
        toast(err instanceof Error ? err.message : String(err), "error")
      })
    return () => {
      live = false
    }
  }, [model, taskId, tabId])
  const options = (sessions ?? []).map((s) => ({
    id: s.sessionId,
    label: `${name(s.engine)} · ${dayClock(s.at)}`,
    ...(s.said ? { detail: s.said } : {}),
    ...(s.current ? { note: t("bots.sessionCurrent") } : s.blocked ? { note: t(WHY[s.blocked]) } : {}),
    ...(s.blocked ? { disabled: true, dim: true } : {}),
  }))
  return (
    <ChoiceMenu
      key="sessions"
      heading={t("bots.sessions")}
      options={options}
      value={sessions?.find((s) => s.current)?.sessionId ?? ""}
      onBack={props.onBack}
      footer={
        sessions && (
          <p className={MENU_NOTE}>{sessions.length === 0 ? t("bots.sessionsEmpty") : t("bots.sessionsNote")}</p>
        )
      }
      onPick={(id) => {
        const pick = sessions?.find((s) => s.sessionId === id)
        props.onDone()
        if (!pick || pick.current || pick.blocked) return
        const engine = name(pick.engine)
        dialog.set(
          <ConfirmDialog
            tone="primary"
            title={t("bots.resumeTitle", { engine })}
            body={t("bots.resumeBody", { engine, when: dayClock(pick.at) })}
            confirmLabel={t("bots.resumeConfirm")}
            onConfirm={async () => {
              await model.client.request("bots.resumeSession" as never, { taskId, tabId, sessionId: id })
              toast(t("bots.resumed", { engine }))
            }}
          />,
        )
      }}
    />
  )
}
