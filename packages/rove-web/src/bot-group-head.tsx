import { type BotGroup, memberLabel } from "@sma1lboy/rove-core/bots/group.ts"
import { IconDots, IconUser } from "@tabler/icons-react"
import { useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "./bot-avatar.tsx"
import { GroupDialog, dissolveGroup } from "./bot-group-dialog.tsx"
import { GroupFace } from "./bot-group-rows.tsx"
import { t } from "./i18n/index.ts"
import { backToTasks, useNarrow } from "./layout.ts"
import type { AppModel } from "./model.ts"
import { openMenu } from "./rail-view.tsx"
import { useStore } from "./store.ts"
import { type MenuItem, botGroupFrom, dialog, menu } from "./ui.ts"
import { BOT_AVATAR_ROW, BOT_ROW_SUB, BOT_ROW_TEXT } from "./ui/bot.ts"
import { Button } from "./ui/button.tsx"
import { DialogShell } from "./ui/dialogs.tsx"
import { Mark } from "./ui/glyph.tsx"
import { GlassButton } from "./ui/nav-button.tsx"
import { PhoneBar } from "./ui/phone.tsx"
import { Sheet } from "./ui/sheet.tsx"

const ROLE = "flex-none text-meta text-subtle-foreground"
const MEMBER = "flex min-h-11 items-center gap-2.5 py-1"

function GroupDetails(props: {
  model: AppModel
  group: BotGroup
  locked: boolean
  task: (id: string) => TaskRow | undefined
  edit: () => void
  close: () => void
}) {
  const { group } = props
  return (
    <div className="flex min-h-0 flex-col gap-3 [&_p]:m-0" data-group-details="">
      <ul className="m-0 flex list-none flex-col p-0">
        <li className={MEMBER}>
          <span className="grid size-8 flex-none place-items-center rounded-full bg-secondary text-muted-foreground">
            <IconUser className="size-4" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-auto truncate">{t("bots.you")}</span>
          <span className={ROLE}>{t("bots.owner")}</span>
        </li>
        {group.members.map((member, i) => (
          <li key={member.taskId} className={MEMBER}>
            <BotAvatar task={props.task(member.taskId) ?? { repo: member.id }} className={BOT_AVATAR_ROW} />
            <span className="min-w-0 flex-auto truncate">{memberLabel(member)}</span>
            {i === 0 && <span className={ROLE}>{t("bots.firstReply")}</span>}
          </li>
        ))}
      </ul>
      <p className="text-meta text-muted-foreground">{t("bots.groupRules")}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={props.locked}
          onClick={() => {
            props.close()
            props.edit()
          }}
        >
          {t("bots.editGroup")}
        </Button>
        <Button
          tone="dangerQuiet"
          disabled={props.locked}
          onClick={() => {
            props.close()
            dissolveGroup(props.model, group)
          }}
        >
          {t("bots.dissolve")}
        </Button>
      </div>
    </div>
  )
}

function useBack(back: () => void) {
  const from = useStore(botGroupFrom)
  const narrow = useNarrow()
  return {
    from,
    narrow,
    label: t(from === "list" ? "bots.groups" : "bots.backToList"),
    run: from === "list" || !narrow ? back : backToTasks,
  }
}

export function GroupBack({ back }: { back: () => void }) {
  const go = useBack(back)
  if (go.narrow) return <PhoneBar back={{ label: go.label, onClick: go.run }} />
  if (go.from !== "list") return null
  return (
    <div className="flex min-h-12 items-center px-3 py-1.5">
      <Button variant="icon" aria-label={go.label} title={go.label} onClick={go.run}>
        <Mark is="back" />
      </Button>
    </div>
  )
}

export function GroupHead(props: {
  model: AppModel
  group: BotGroup
  locked: boolean
  saved: () => void
  back: () => void
}) {
  const { model, group, locked } = props
  const go = useBack(props.back)
  const narrow = go.narrow
  const tasks = useStore(model.tasks)?.tasks ?? []
  const task = (id: string) => tasks.find((row) => row.id === id)
  const [sheet, setSheet] = useState(false)
  const edit = () => dialog.set(<GroupDialog model={model} group={group} saved={props.saved} />)
  const details = (close: () => void) => (
    <GroupDetails model={model} group={group} locked={locked} task={task} edit={edit} close={close} />
  )
  const showDetails = () =>
    narrow
      ? setSheet(true)
      : dialog.set(<DialogShell title={group.name}>{details(() => dialog.set(null))}</DialogShell>)
  const items: MenuItem[] = [
    { label: t("bots.groupDetails"), run: showDetails },
    ...(locked
      ? []
      : [
          { label: t("bots.editGroup"), run: edit },
          { label: t("bots.dissolve"), section: "danger", danger: true, run: () => dissolveGroup(model, group) },
        ]),
  ]
  const title = (
    <Button
      variant="row"
      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-sm text-left focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-ring"
      aria-haspopup="dialog"
      data-group-title=""
      onClick={showDetails}
    >
      <GroupFace group={group} task={task} />
      <span className={BOT_ROW_TEXT}>
        <h1 className="m-0 truncate text-title font-semibold text-foreground">{group.name}</h1>
        <span className={BOT_ROW_SUB}>
          {t("bots.groupSub", { count: group.members.length, name: group.members[0]?.name ?? "" })}
        </span>
      </span>
    </Button>
  )
  if (narrow)
    return (
      <>
        <PhoneBar back={{ label: go.label, onClick: go.run }}>
          {title}
          <GlassButton
            kind="group-menu"
            label={t("bots.groupActions")}
            onClick={() => menu.set({ x: 0, y: 0, items, fromKeyboard: true })}
          >
            <IconDots className="size-5" aria-hidden="true" />
          </GlassButton>
        </PhoneBar>
        {sheet && (
          <Sheet label={group.name} title={group.name} onClose={() => setSheet(false)}>
            {(close) => <div className="px-4 pb-4">{details(close)}</div>}
          </Sheet>
        )}
      </>
    )
  return (
    <div className="flex min-h-12 items-center gap-1.5 border-b-hairline border-border px-3 py-1.5">
      {go.from === "list" && (
        <Button variant="icon" aria-label={go.label} title={go.label} onClick={go.run}>
          <Mark is="back" />
        </Button>
      )}
      {title}
      <Button
        variant="icon"
        aria-label={t("bots.groupActions")}
        title={t("bots.groupActions")}
        aria-haspopup="menu"
        onClick={(e) => openMenu(e, items)}
      >
        <IconDots className="size-4" aria-hidden="true" />
      </Button>
    </div>
  )
}
