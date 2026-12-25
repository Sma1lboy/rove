import type { BotGroup, GroupMember } from "@sma1lboy/rove-core/bots/group.ts"
import { clippedMarkdownAsPlain } from "@sma1lboy/rove-core/lib/pure/display/markdown-plain.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import { Arrive } from "@sma1lboy/rove-ui/motion.tsx"
import { PhoneStatusRow } from "@sma1lboy/rove-ui/phone.tsx"
import type { MouseEvent, ReactNode } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "../bot-avatar.tsx"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { BOTS_KEY, type NavRow } from "../rail/rail.ts"
import { useNarrow } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import { botGroupFocus, page } from "../ui.ts"
import { BOT_AVATAR, BOT_ROW, BOT_ROW_SUB, BOT_ROW_TEXT } from "../ui/chat/bot.ts"
import { ROW_TITLE_RAIL, rowClass } from "../ui/rail/row.ts"
import { warmGroup } from "./bot-group-messages.ts"
import { freshGroups, goneGroups, openGroup, useGroups } from "./bot-groups.ts"
import { restingPose } from "./bots.ts"

export function GroupFace({
  group,
  task,
  large,
}: { group: BotGroup; task: (id: string) => TaskRow | undefined; large?: boolean }) {
  const face = large ? "size-8" : "size-5"
  return (
    <span className={`relative flex-none ${large ? "size-12" : "size-8"}`} aria-hidden="true">
      {group.members.slice(0, 2).map((m, i) => (
        <span key={m.taskId} className={`absolute ${face} ${i ? "right-0 bottom-0" : "top-0 left-0"}`}>
          <BotAvatar
            task={task(m.taskId) ?? { repo: m.id }}
            action={restingPose(task(m.taskId))}
            className={`${BOT_AVATAR} ${face}`}
          />
        </span>
      ))}
    </span>
  )
}

export function FaceStack({
  members,
  task,
  size = "size-5",
}: {
  members: readonly GroupMember[]
  task: (id: string) => TaskRow | undefined
  size?: string
}) {
  const more = members.length - 3
  return (
    <span className="flex flex-none items-center" aria-hidden="true">
      {members.slice(0, 3).map((m, i) => (
        <span
          key={m.taskId}
          className={`${size} ${i ? "-ml-1.5" : ""} flex-none rounded-full bg-background ring-2 ring-background motion-safe:animate-fade-in`}
        >
          <BotAvatar
            task={task(m.taskId) ?? { repo: m.id }}
            action={restingPose(task(m.taskId))}
            className={`${BOT_AVATAR} ${size}`}
          />
        </span>
      ))}
      {more > 0 && <span className="ml-1 font-sans text-meta text-muted-foreground">+{more}</span>}
    </span>
  )
}

export function groupLine(group: BotGroup): string {
  const last = group.last && (group.lastPlain ? group.last : clippedMarkdownAsPlain(group.last))
  if (last) return group.lastBy ? `${group.lastBy}: ${last}` : last
  const names = group.members.map((m) => m.name).join(" · ")
  return group.name.startsWith(names) ? t("bots.groupSub", { count: group.members.length }) : names
}

export function GroupSub({ group, className }: { group: BotGroup; className: string }) {
  return (
    <span
      className={`flex min-w-0 items-center gap-1.5 ${className}`}
      data-group-writing={group.writing ? "" : undefined}
    >
      <span className="truncate">{groupLine(group)}</span>
      {group.writing && (
        <span className="flex-none text-primary" title={t("bots.groupWriting")}>
          <Dots />
        </span>
      )}
    </span>
  )
}

export function GroupRailRows({
  model,
  query,
  task,
  menu,
}: {
  model: AppModel
  query: string
  task: (id: string) => TaskRow | undefined
  menu: (e: MouseEvent, group: BotGroup) => void
}) {
  const narrow = useNarrow()
  const focus = useStore(botGroupFocus)
  const current = useStore(page) === "bots" ? focus : null
  const term = query.trim().toLowerCase()
  const groups = (useGroups(model).value?.groups ?? []).filter((g) => g.name.toLowerCase().includes(term))
  return groups.map((group) => (
    <Arrive key={group.id} fresh={freshGroups.has(group.id)} leave={() => goneGroups.has(group.id)}>
      {narrow ? (
        <PhoneStatusRow
          data-group-row={group.id}
          mark={<GroupFace group={group} task={task} />}
          title={group.name}
          line2={<GroupSub group={group} className="" />}
          status={null}
          onClick={() => openGroup(group.id)}
          onContextMenu={(e) => menu(e, group)}
        />
      ) : (
        <Button
          variant="row"
          data-group-row={group.id}
          className={`${rowClass({ selected: current === group.id, size: "rail" })} ${BOT_ROW}`}
          onClick={() => openGroup(group.id)}
          onPointerEnter={(e) => e.buttons === 0 && warmGroup(model, group.id)}
          onContextMenu={(e) => menu(e, group)}
        >
          <GroupFace group={group} task={task} />
          <span className={BOT_ROW_TEXT}>
            <span className={ROW_TITLE_RAIL}>{group.name}</span>
            <GroupSub group={group} className={BOT_ROW_SUB} />
          </span>
        </Button>
      )}
    </Arrive>
  ))
}

export function withGroupRows(
  body: ReactNode[],
  rows: readonly NavRow[],
  collapsed: ReadonlySet<string>,
  searching: string,
  render: (query: string) => ReactNode,
): ReactNode[] {
  const bots = `project:${BOTS_KEY}`
  const botsAt = rows.findIndex((row) => row.id === bots)
  const nextProject = rows.findIndex((row, i) => i > botsAt && row.kind === "project")
  const at = botsAt < 0 ? (searching ? 0 : -1) : collapsed.has(bots) ? -1 : nextProject < 0 ? rows.length : nextProject
  return at < 0 ? body : [...body.slice(0, at), render(searching), ...body.slice(at)]
}
