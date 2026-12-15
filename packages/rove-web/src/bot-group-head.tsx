import type { BotGroup } from "@sma1lboy/rove-core/bots/group.ts"
import { IconChecklist, IconDots, IconLayoutSidebarRight, IconSearch } from "@tabler/icons-react"
import { GroupDialog, dissolveGroup } from "./bot-group-dialog.tsx"
import { FaceStack } from "./bot-group-rows.tsx"
import { t } from "./i18n/index.ts"
import { backToTasks, useNarrow } from "./layout.ts"
import type { AppModel } from "./model.ts"
import { openMenu } from "./rail-view.tsx"
import { useStore } from "./store.ts"
import { type MenuItem, botGroupFrom, dialog, menu } from "./ui.ts"
import { BOT_ROW_SUB, BOT_ROW_TEXT } from "./ui/bot.ts"
import { Button } from "./ui/button.tsx"
import { Mark } from "./ui/glyph.tsx"
import { EASE_COLORS } from "./ui/motion.tsx"
import { GlassButton } from "./ui/nav-button.tsx"
import { PhoneBar } from "./ui/phone.tsx"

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
  side: (tab?: "members" | "board" | "search") => void
  sideOpen: boolean
  board?: { readonly todo: number; readonly open: number }
}) {
  const { model, group, locked } = props
  const go = useBack(props.back)
  const narrow = go.narrow
  const tasks = useStore(model.tasks)?.tasks ?? []
  const task = (id: string) => tasks.find((row) => row.id === id)
  const edit = () => dialog.set(<GroupDialog model={model} group={group} saved={props.saved} />)
  const items: MenuItem[] = [
    { label: t("bots.searchOpen"), run: () => props.side("search") },
    { label: t("bots.sideTitle"), run: () => props.side("members") },
    { label: t("bots.sideBoard"), run: () => props.side("board") },
    ...(locked
      ? []
      : [
          { label: t("bots.editGroup"), section: "manage", run: edit },
          { label: t("bots.dissolve"), section: "danger", danger: true, run: () => dissolveGroup(model, group) },
        ]),
  ]
  const title = (
    <Button
      variant="row"
      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-sm text-left focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-ring"
      aria-haspopup="dialog"
      data-group-title=""
      onClick={() => props.side("members")}
    >
      <span className={BOT_ROW_TEXT}>
        <h1 className="m-0 truncate text-title font-semibold text-foreground">{group.name}</h1>
        <span className={`${BOT_ROW_SUB} flex items-center gap-1.5`}>
          <FaceStack members={group.members} task={task} size="size-4" />
          {t("bots.groupSub", { count: group.members.length })}
        </span>
      </span>
    </Button>
  )
  if (narrow)
    return (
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
    )
  return (
    <div className="flex min-h-12 items-center gap-1.5 border-b-hairline border-border px-3 py-1.5">
      {go.from === "list" && (
        <Button variant="icon" aria-label={go.label} title={go.label} onClick={go.run}>
          <Mark is="back" />
        </Button>
      )}
      {title}
      {props.board && props.board.open > 0 && (
        <Button
          variant="row"
          data-group-board-chip=""
          title={t("bots.sideBoard")}
          className={`flex h-7 flex-none items-center gap-1 rounded-sm px-1.5 font-sans text-meta text-muted-foreground hover:bg-accent hover:text-foreground motion-safe:animate-fade-in ${EASE_COLORS}`}
          onClick={() => props.side("board")}
        >
          <IconChecklist className="size-4" aria-hidden="true" />
          {props.board.todo > 0
            ? t("bots.boardTodoCount", { count: props.board.todo })
            : t("bots.boardNoted", { count: props.board.open })}
        </Button>
      )}
      <Button
        variant="icon"
        aria-label={t("bots.searchOpen")}
        title={t("bots.searchOpen")}
        data-group-search-open=""
        onClick={() => props.side("search")}
      >
        <IconSearch className="size-4" aria-hidden="true" />
      </Button>
      <Button
        variant="icon"
        aria-label={t("bots.sidePanel")}
        title={t("bots.sidePanel")}
        aria-pressed={props.sideOpen}
        data-group-side-toggle=""
        onClick={() => props.side()}
      >
        <IconLayoutSidebarRight className="size-4" aria-hidden="true" />
      </Button>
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
