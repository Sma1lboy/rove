import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ACTIONS, DIALOG_BODY, INPUT, TEXTAREA } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import { remember, useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { cancelForm, useFormDraft } from "../terminal/composer/form-draft.ts"
import { closeDialog, dialog, toast } from "../ui.ts"
import { BOT_CONN_NOTE } from "../ui/chat/bot.ts"
import { ConfirmInline } from "../ui/controls/confirm-inline.tsx"
import { DialogShell } from "../ui/controls/dialogs.tsx"
import type { BotRole } from "./bot-start.ts"

type Roles = { roles: BotRole[] }

export function useRoles(model: AppModel): { roles: BotRole[]; unread: boolean } {
  const read = useRemembered<Roles>(model, "bots.roles", undefined)
  return { roles: read.failed ? [] : (read.value?.roles ?? []), unread: read.failed }
}

export async function keepRole(
  model: AppModel,
  role: { id?: string; name: string; purpose: string },
): Promise<BotRole> {
  /* act-ok: 3 role dialog has busy */
  const reply = await model.client.request<Roles & { role: BotRole }>("bots.roleSave" as never, role)
  remember(model, "bots.roles", undefined, { roles: reply.roles })
  toast(t(role.id ? "bots.roleUpdated" : "bots.roleSaved", { name: reply.role.name }))
  return reply.role
}

export function RoleDialog(props: {
  model: AppModel
  role: { id?: string; name: string; purpose: string }
  from?: string
  taskId?: string
  heading?: string | null
  onDone: () => void
}) {
  const { model, role, onDone } = props
  const { roles, unread } = useRoles(model)
  const key = `form/bot-role/${role.id ?? `from/${props.taskId}`}`
  const form = useFormDraft(key, { name: role.name, purpose: role.purpose })
  const { name, purpose } = form.now
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [removing, setRemoving] = useState(false)
  const called = name.trim()
  const taken = roles.some((row) => row.id !== role.id && row.name.toLowerCase() === called.toLowerCase())
  const run = (work: () => Promise<unknown>): void => {
    setBusy(true)
    setError("")
    const done = () => {
      form.clear()
      onDone()
    }
    work().then(done, (err) => {
      setBusy(false)
      setError(err instanceof Error ? err.message : String(err))
    })
  }
  const remove = (): void =>
    run(async () => {
      /* act-ok: 3 role dialog has busy */
      const reply = await model.client.request<Roles>("bots.roleDelete" as never, { id: role.id })
      remember(model, "bots.roles", undefined, reply)
      toast(t("bots.roleRemoved", { name: role.name }))
    })
  return (
    <DialogShell title={t(role.id ? "bots.roleEditTitle" : "bots.roleSaveTitle")} keeps onClose={onDone}>
      <form
        className={DIALOG_BODY}
        onSubmit={(e) => {
          e.preventDefault()
          if (busy || unread || taken || !called || !purpose.trim()) return
          run(() => keepRole(model, { ...(role.id ? { id: role.id } : {}), name, purpose }))
        }}
      >
        <input
          className={INPUT}
          aria-label={t("bots.roleName")}
          placeholder={t("bots.roleName")}
          spellCheck={false}
          maxLength={80}
          value={name}
          onChange={(e) => form.patch({ name: e.target.value })}
        />
        <textarea
          className={`${INPUT} ${TEXTAREA} flex-none`}
          aria-label={t("bots.purpose")}
          placeholder={t("bots.purpose")}
          maxLength={2000}
          rows={5}
          value={purpose}
          onChange={(e) => form.patch({ purpose: e.target.value })}
        />
        <p className={BOT_CONN_NOTE}>
          {role.id
            ? t("bots.roleKeepsEdit")
            : props.from
              ? `${t(props.heading ? "bots.roleFound" : "bots.roleNotFound", { name: props.from, heading: props.heading ?? "" })} ${t("bots.roleKeeps", { name: props.from })}`
              : t("bots.roleKeepsEdit")}
        </p>
        <ErrorLine className="flex-none">
          {unread ? t("bots.roleBlocked") : taken ? t("bots.roleTaken", { name: called }) : error}
        </ErrorLine>
        {removing ? (
          <ConfirmInline
            body={t("bots.roleRemoveBody", { name: role.name })}
            action={t("bots.roleRemove")}
            busy={busy}
            onCancel={() => setRemoving(false)}
            onConfirm={remove}
          />
        ) : (
          <div className={ACTIONS}>
            {role.id && (
              <Button variant="linkDanger" className="mr-auto" onClick={() => setRemoving(true)}>
                {t("bots.roleRemove")}
              </Button>
            )}
            <Button variant="link" onClick={() => cancelForm(key, onDone)}>
              {t("dialog.cancel")}
            </Button>
            <Button tone="primary" type="submit" busy={busy} disabled={unread || taken || !called || !purpose.trim()}>
              {t("dialog.save")}
            </Button>
          </div>
        )}
      </form>
    </DialogShell>
  )
}

export function openSaveRole(model: AppModel, task: TaskRow): void {
  model.client
    .request<{ purpose: string; heading: string | null }>("bots.rolePurpose" as never, { taskId: task.id })
    .then(
      (reply) =>
        dialog.set(
          <RoleDialog
            model={model}
            role={{ name: task.label, purpose: reply.purpose }}
            from={task.label}
            taskId={task.id}
            heading={reply.heading}
            onDone={closeDialog}
          />,
        ),
      (err) => toast(err instanceof Error ? err.message : String(err)),
    )
}
