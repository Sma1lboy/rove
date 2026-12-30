import { type BotGroup, GROUP_LIMIT } from "@sma1lboy/rove-core/bots/group.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CheckRow } from "@sma1lboy/rove-ui/check-row.tsx"
import { INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "../bot-avatar.tsx"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { useStore } from "../store.ts"
import { type MenuItem, botGroupFocus, closeDialog, dialog } from "../ui.ts"
import { BOT_AVATAR_ROW, BOT_DIALOG_BODY, BOT_ROW_SUB } from "../ui/chat/bot.ts"
import { ConfirmDialog, DialogActions, DialogShell, useSubmit } from "../ui/controls/dialogs.tsx"
import { SectionPending } from "../ui/controls/stale.tsx"
import { dropSends } from "../unsent/log.ts"
import { forgetGroup } from "./bot-group-messages.ts"
import { GroupFace } from "./bot-group-rows.tsx"
import {
  botRef,
  canGroup,
  freshGroups,
  goneGroups,
  groupChoices,
  groupsChanged,
  openGroup,
  useGroups,
} from "./bot-groups.ts"
import { openNewBot } from "./bots-dialog.tsx"

function NeedAnotherBot({ addBot }: { addBot: () => void }) {
  return (
    <div className="flex flex-col items-start gap-2">
      <p className="text-muted-foreground">{t("bots.needAnother")}</p>
      <Button tone="primary" className="gap-1" onClick={addBot}>
        <Icon name="add" />
        {t("bots.fresh")}
      </Button>
    </div>
  )
}

export function GroupDialog({
  model,
  group,
  preset = [],
  draftName = "",
  saved,
}: {
  model: AppModel
  group?: BotGroup
  preset?: readonly string[]
  draftName?: string
  saved: (group: BotGroup) => void
}) {
  const bots = (useStore(model.tasks)?.tasks ?? [])
    .filter(canGroup)
    .sort((a, b) => Number(preset.includes(b.id)) - Number(preset.includes(a.id)))
  const [name, setName] = useState(group?.name ?? draftName)
  const [picked, setPicked] = useState(() => group?.members.map((member) => member.taskId) ?? [...preset])
  const { busy, error, submit } = useSubmit()
  const selected = picked.flatMap((id) => bots.find((task) => task.id === id) ?? [])
  const gone = group?.members.filter((m) => picked.includes(m.taskId) && !bots.some((b) => b.id === m.taskId)) ?? []
  const suggested = selected
    .map((row) => row.label)
    .join(" · ")
    .slice(0, 100)
  const ready = !busy && !gone.length && selected.length >= 2 && selected.length <= GROUP_LIMIT
  const toggle = (id: string) => setPicked(picked.includes(id) ? picked.filter((p) => p !== id) : [...picked, id])
  const arriving = group ? [] : picked.filter((id) => !bots.some((bot) => bot.id === id))
  const reopen = (ids: readonly string[]) =>
    dialog.set(<GroupDialog model={model} preset={ids} draftName={name} saved={saved} />)
  const addBot = () => {
    closeDialog()
    openNewBot(model, {
      made: (id) => reopen(picked.length < GROUP_LIMIT ? [...picked, id] : picked),
      cancelled: () => reopen(picked),
    })
  }
  const save = () =>
    submit(async () => {
      const next = await model.client.request<BotGroup>("bots.groupSave", {
        ...(group && { id: group.id, updated: group.updated }),
        name: name.trim() || suggested,
        members: selected.map(botRef),
      })
      groupsChanged()
      saved(next)
    })
  return (
    <DialogShell title={t(group ? "bots.editGroup" : "bots.newGroup")} typed={draftName !== "" && name !== ""}>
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
        {bots.length + arriving.length < 2 && !group ? (
          <NeedAnotherBot addBot={addBot} />
        ) : (
          <p className="text-muted-foreground">{t("bots.pickMembers")}</p>
        )}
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
                onToggle={() => toggle(bot.id)}
              />
            )
          })}
          {gone.map((member) => (
            <CheckRow
              key={member.taskId}
              name={member.name}
              checked
              icon={<BotAvatar task={{ repo: member.id }} className={BOT_AVATAR_ROW} />}
              disabled={busy}
              onToggle={() => toggle(member.taskId)}
              right={<span className="text-meta text-warning">{t("bots.memberUnavailable")}</span>}
            />
          ))}
        </div>
        {arriving.length > 0 && (
          <p className={BOT_ROW_SUB} data-group-arriving="">
            {t("bots.botArriving")}
          </p>
        )}
        {!group && bots.length + arriving.length >= 2 && (
          <Button variant="link" className="self-start" onClick={addBot}>
            {t("bots.addNewBot")}
          </Button>
        )}
        {group && selected.some((bot) => !group.members.some((m) => m.taskId === bot.id)) && (
          <p className="text-muted-foreground">{t("bots.newMembersSee")}</p>
        )}
        {gone.length > 0 && <p className="text-warning">{t("bots.missingMembers")}</p>}
        <ErrorLine>{error && t("bots.groupSaveError")}</ErrorLine>
        <DialogActions
          busy={busy}
          disabled={!ready && !busy}
          submitLabel={t(group ? "dialog.save" : "bots.startGroup")}
        />
      </form>
    </DialogShell>
  )
}

const NewGroupDialog = ({
  model,
  preset,
  made,
}: { model: AppModel; preset?: readonly string[]; made?: () => void }) => (
  <GroupDialog
    model={model}
    preset={preset}
    saved={(next) => {
      freshGroups.add(next.id)
      made?.()
      openGroup(next.id)
    }}
  />
)

export function newGroup(model: AppModel, preset?: readonly string[], made?: () => void) {
  dialog.set(<NewGroupDialog model={model} preset={preset} made={made} />)
}

function InviteDialog({ model, task }: { model: AppModel; task: TaskRow }) {
  const read = useGroups(model)
  const tasks = useStore(model.tasks)?.tasks ?? []
  const byId = new Map(tasks.map((row) => [row.id, row]))
  const { joined, open } = groupChoices(read.value?.groups ?? [], task.id)
  const [going, setGoing] = useState<string | null>(null)
  const { busy, error, submit } = useSubmit()
  const join = (group: BotGroup) => {
    setGoing(group.id)
    return submit(async () => {
      try {
        const next = await model.client.request<BotGroup>("bots.groupSave", {
          id: group.id,
          updated: group.updated,
          name: group.name,
          members: [...group.members.map(({ id, taskId }) => ({ id, taskId })), botRef(task)],
        })
        groupsChanged()
        openGroup(next.id)
      } catch (err) {
        read.reload()
        throw err
      }
    })
  }
  if (read.value && !open.length) return <NewGroupDialog model={model} preset={[task.id]} />
  return (
    <DialogShell title={t("bots.inviteTitle", { name: task.label })}>
      <div className={BOT_DIALOG_BODY}>
        {!read.value ? (
          <SectionPending {...read} onRetry={read.reload} rows={2} />
        ) : (
          <div className="min-h-0 overflow-y-auto" data-invite-groups="">
            {open.map((group) => (
              <Button
                key={group.id}
                variant="row"
                className="flex w-full items-center gap-2 rounded-item px-2 py-2 text-left transition-colors duration-120 ease-out hover:bg-accent focus-visible:-outline-offset-1! motion-reduce:transition-none"
                onClick={() => !busy && void join(group)}
              >
                <GroupFace group={group} task={(id) => byId.get(id)} />
                <span className="min-w-0 flex-1 truncate font-sans text-body font-medium text-foreground">
                  {group.name}
                </span>
                {busy && going === group.id ? (
                  <Dots />
                ) : (
                  <span className={BOT_ROW_SUB}>{`${group.members.length}/${GROUP_LIMIT}`}</span>
                )}
              </Button>
            ))}
          </div>
        )}
        {joined.length > 0 && (
          <p className={BOT_ROW_SUB}>{t("bots.alreadyIn", { names: joined.map((g) => g.name).join(" · ") })}</p>
        )}
        {open.length > 0 && <p className="text-muted-foreground">{t("bots.newMembersSee")}</p>}
        <Button className="gap-1 self-start" onClick={() => newGroup(model, [task.id])}>
          <Icon name="add" />
          {t("bots.newGroupWith", { name: task.label })}
        </Button>
        <ErrorLine>{error && t("bots.groupSaveError")}</ErrorLine>
      </div>
    </DialogShell>
  )
}

export const inviteBot = (model: AppModel, task: TaskRow) => dialog.set(<InviteDialog model={model} task={task} />)

export function groupMenu(model: AppModel, group: BotGroup, saved: (group: BotGroup) => void = () => {}): MenuItem[] {
  return [
    { label: t("bots.openGroup"), run: () => openGroup(group.id) },
    { label: t("bots.editGroup"), run: () => dialog.set(<GroupDialog model={model} group={group} saved={saved} />) },
    { label: t("bots.dissolve"), section: "danger", danger: true, run: () => dissolveGroup(model, group) },
  ]
}

export function dissolveGroup(model: AppModel, group: BotGroup) {
  dialog.set(
    <ConfirmDialog
      title={t("bots.dissolveTitle", { name: group.name })}
      body={t("bots.dissolveBody")}
      confirmLabel={t("bots.dissolveConfirm")}
      onConfirm={async () => {
        await model.client.request("bots.groupDelete", { id: group.id, updated: group.updated }).catch(() => {
          throw new Error(t("bots.dissolveError"))
        })
        goneGroups.add(group.id)
        forgetGroup(group.id)
        dropSends((send) => send.args.id === group.id)
        groupsChanged()
        if (botGroupFocus.get() === group.id) botGroupFocus.set(null)
      }}
    />,
  )
}
