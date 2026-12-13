import { type BotGroup, GROUP_LIMIT } from "@sma1lboy/rove-core/bots/group.ts"
import { useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "./bot-avatar.tsx"
import { isBot } from "./bots.ts"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import { useStore } from "./store.ts"
import { BOT_AVATAR_ROW, BOT_DIALOG_BODY, BOT_ROW_SUB } from "./ui/bot.ts"
import { CheckRow } from "./ui/check-row.tsx"
import { DialogActions, DialogShell, useSubmit } from "./ui/dialogs.tsx"
import { ErrorLine } from "./ui/error-line.tsx"
import { INPUT } from "./ui/text.ts"

export const canGroup = (task: TaskRow) => isBot(task) && !task.machine && !task.deleting && !task.archived

export function GroupDialog({
  model,
  group,
  saved,
}: {
  model: AppModel
  group?: BotGroup
  saved: (group: BotGroup) => void
}) {
  const bots = (useStore(model.tasks)?.tasks ?? []).filter(canGroup)
  const [name, setName] = useState(group?.name ?? "")
  const [picked, setPicked] = useState(() => group?.members.map((member) => member.taskId) ?? [])
  const { busy, error, submit } = useSubmit()
  const selected = picked.flatMap((id) => bots.find((task) => task.id === id) ?? [])
  const suggested = selected
    .map((row) => row.label)
    .join(" · ")
    .slice(0, 100)
  const ready = !busy && selected.length >= 2 && selected.length <= GROUP_LIMIT
  const save = () =>
    submit(async () => {
      const next = await model.client.request<BotGroup>("bots.groupSave", {
        ...(group && { id: group.id, updated: group.updated }),
        name: name.trim() || suggested,
        members: selected.map((bot) => ({ taskId: bot.id, id: bot.repo.split(/[\\/]/).pop() })),
      })
      saved(next)
    })
  return (
    <DialogShell title={t(group ? "bots.editGroup" : "bots.newGroup")}>
      <form
        className={BOT_DIALOG_BODY}
        onSubmit={(e) => {
          e.preventDefault()
          if (ready) void save()
        }}
      >
        <input
          className={INPUT}
          value={name}
          maxLength={100}
          aria-label={t("bots.groupName")}
          placeholder={suggested || t("bots.groupName")}
          onChange={(e) => setName(e.target.value)}
        />
        <p className="text-muted-foreground">{t("bots.pickMembers")}</p>
        <div className="min-h-0 overflow-y-auto">
          {bots.map((bot) => {
            const checked = picked.includes(bot.id)
            return (
              <CheckRow
                key={bot.id}
                name={bot.label}
                checked={checked}
                icon={<BotAvatar task={bot} className={BOT_AVATAR_ROW} />}
                disabled={busy || (!checked && selected.length >= GROUP_LIMIT)}
                onToggle={() => setPicked(checked ? picked.filter((id) => id !== bot.id) : [...picked, bot.id])}
                right={selected[0] === bot && <span className={BOT_ROW_SUB}>{t("bots.firstReply")}</span>}
              />
            )
          })}
        </div>
        {picked.length > selected.length && <p className="text-warning">{t("bots.missingMembers")}</p>}
        <ErrorLine>{error && t("bots.groupSaveError")}</ErrorLine>
        <DialogActions busy={!ready} submitLabel={t(group ? "dialog.save" : "bots.startGroup")} />
      </form>
    </DialogShell>
  )
}
