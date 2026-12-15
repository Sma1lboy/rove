import type { GroupBoard } from "@sma1lboy/rove-core/bots/group-board.ts"
import {
  type BotGroup,
  type GroupQuote,
  type GroupThread,
  type GroupTurn,
  memberLabel,
} from "@sma1lboy/rove-core/bots/group.ts"
import { IconChevronLeft, IconUser } from "@tabler/icons-react"
import { type ReactNode, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "./bot-avatar.tsx"
import { stopMember } from "./bot-group-activity.tsx"
import { BoardPane } from "./bot-group-board.tsx"
import { GroupComposer } from "./bot-group-composer.tsx"
import { GroupDetails } from "./bot-group-head.tsx"
import { type GroupMsg, clock, working } from "./bot-group-messages.ts"
import { GroupStream, type StreamActions } from "./bot-group-stream.tsx"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import type { Remembered } from "./remembered.ts"
import { useRemembered } from "./remembered.ts"
import { BOT_AVATAR_ROW } from "./ui/bot.ts"
import { Button } from "./ui/button.tsx"
import { SectionPending } from "./ui/stale.tsx"
import { Tabs } from "./ui/tabs.tsx"

export type SideTab = "members" | "threads" | "board" | "settings"
const MEMBER = "flex min-h-11 items-start gap-2.5 px-2 py-1.5"
const STATE = { reading: "bots.memberJudging", next: "bots.memberQueued", replying: "bots.memberReplying" } as const
const SUB = "block truncate font-sans text-meta text-muted-foreground"

export interface SideProps {
  model: AppModel
  group: BotGroup
  turn: GroupTurn | null
  tab: SideTab
  setTab: (tab: SideTab) => void
  thread: string | null
  setThread: (root: string | null) => void
  task: (id: string) => TaskRow | undefined
  locale: string
  locked: boolean
  edit: () => void
  reload: () => void
  reveal: (ref: string) => void
  board: Remembered<GroupBoard>
  threads: Remembered<{ threads: { root: string; quote: GroupQuote; count: number; at: number }[] }>
  cue: unknown
  act: StreamActions
}

function Members(props: SideProps) {
  const { group, turn } = props
  const info = useRemembered<{ members: { taskId: string; role: string }[] }>(props.model, "bots.groupInfo", {
    id: group.id,
  })
  const busy = working(turn)
  return (
    <ul className="m-0 flex list-none flex-col p-0" data-group-members="">
      <li className={MEMBER}>
        <span className="grid size-8 flex-none place-items-center rounded-full bg-secondary text-muted-foreground">
          <IconUser className="size-4" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-auto">
          <span className="block truncate text-foreground">{t("bots.you")}</span>
          <span className={SUB}>{t("bots.owner")}</span>
        </span>
      </li>
      {group.members.map((member) => {
        const task = props.task(member.taskId)
        const now = busy.find((w) => w.member.taskId === member.taskId)
        const role = info.value?.members.find((m) => m.taskId === member.taskId)?.role
        return (
          <li key={member.taskId} className={MEMBER} data-group-member={member.handle} data-member-act={now?.act ?? ""}>
            <BotAvatar
              task={task ?? { repo: member.id }}
              action={now ? "working" : "idle"}
              className={BOT_AVATAR_ROW}
            />
            <span className="min-w-0 flex-auto">
              <span className="flex min-w-0 items-baseline gap-2">
                <span className="min-w-0 truncate text-foreground">{memberLabel(member)}</span>
                <span
                  className={`ml-auto flex-none font-sans text-meta ${now ? "text-primary" : task ? "text-subtle-foreground" : "text-error"}`}
                  data-member-state=""
                >
                  {t(now ? STATE[now.act] : task ? "bots.memberIdle" : "bots.memberUnavailable")}
                </span>
              </span>
              {role && <span className="line-clamp-2 font-sans text-meta text-muted-foreground">{role}</span>}
            </span>
            {now && turn && (
              <Button
                variant="link"
                className="flex-none"
                aria-label={t("bots.stopOne", { name: member.name })}
                onClick={() => stopMember(props.model, group.id, turn.seq, member, props.reload)}
              >
                {t("bots.stopReplies")}
              </Button>
            )}
          </li>
        )
      })}
    </ul>
  )
}

function ThreadList(props: SideProps) {
  const read = props.threads
  if (!read.value) return <SectionPending {...read} onRetry={read.reload} rows={3} />
  if (!read.value.threads.length)
    return <p className="m-0 px-2 text-meta text-muted-foreground">{t("bots.threadsEmpty")}</p>
  return (
    <ul className="m-0 flex list-none flex-col p-0" data-group-threads="">
      {read.value.threads.map((th) => (
        <li key={th.root}>
          <Button
            variant="row"
            className="flex w-full cursor-pointer flex-col items-start rounded-md px-2 py-1.5 text-left hover:bg-accent/50"
            data-thread-root={th.root}
            onClick={() => props.setThread(th.root)}
          >
            <span className="flex w-full min-w-0 items-baseline gap-2">
              <strong className="truncate font-semibold text-foreground">
                {th.quote.member?.name ?? t("bots.you")}
              </strong>
              <span className="flex-none font-sans text-meta text-subtle-foreground">{clock(th.at, props.locale)}</span>
            </span>
            <span className="line-clamp-2 text-body text-muted-foreground">{th.quote.excerpt}</span>
            <span className="font-sans text-meta text-primary">{t("bots.inThread")}</span>
          </Button>
        </li>
      ))}
    </ul>
  )
}

function ThreadPane(props: SideProps & { root: string }) {
  const { model, group, root } = props
  const read = useRemembered<{ root: string; quote: GroupQuote; turns: GroupTurn[] }>(
    model,
    "bots.groupThreadRead",
    { id: group.id, root },
    { cue: props.turn?.thread === root ? props.cue : null },
  )
  const thread: GroupThread = { group, turn: props.turn }
  const [reply, setReply] = useState<GroupMsg | null>(null)
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-group-thread={root}>
      <Button variant="link" className="self-start px-2" onClick={() => props.setThread(null)}>
        <IconChevronLeft className="size-4" aria-hidden="true" />
        {t("bots.threadBack")}
      </Button>
      {!read.value ? (
        <SectionPending {...read} onRetry={read.reload} rows={3} />
      ) : (
        <>
          <button
            type="button"
            className="mx-2 mt-2 cursor-pointer border-l-2 border-border pl-2 text-left text-body text-muted-foreground hover:border-primary hover:text-foreground"
            data-thread-root-quote={root}
            onClick={() => props.reveal(root)}
          >
            <strong className="block text-meta font-semibold text-foreground">
              {read.value.quote.member?.name ?? t("bots.you")}
            </strong>
            {read.value.quote.excerpt}
          </button>
          <div className="min-h-0 flex-1 overflow-y-auto pb-2">
            <GroupStream
              turns={read.value.turns}
              task={props.task}
              locale={props.locale}
              act={{ ...props.act, thread: undefined, reply: setReply }}
              counts={{ quoted: new Map(), threads: new Map() }}
            />
          </div>
        </>
      )}
      <GroupComposer
        model={model}
        thread={thread}
        disabled={false}
        reload={() => {
          read.reload()
          props.reload()
        }}
        inThread={root}
        reply={reply}
        clearReply={() => setReply(null)}
      />
    </div>
  )
}

export function GroupSide(props: SideProps) {
  const tabs: { id: SideTab; label: string }[] = [
    { id: "members", label: t("bots.sideMembers") },
    { id: "threads", label: t("bots.sideThreads") },
    { id: "board", label: t("bots.sideBoard") },
    { id: "settings", label: t("bots.sideSettings") },
  ]
  let body: ReactNode
  if (props.tab === "members") body = <Members {...props} />
  else if (props.tab === "threads")
    body = props.thread ? <ThreadPane key={props.thread} {...props} root={props.thread} /> : <ThreadList {...props} />
  else if (props.tab === "board")
    body = (
      <BoardPane
        model={props.model}
        id={props.group.id}
        read={props.board}
        locale={props.locale}
        reveal={props.reveal}
      />
    )
  else
    body = (
      <div className="px-2">
        <GroupDetails
          model={props.model}
          group={props.group}
          locked={props.locked}
          task={props.task}
          edit={props.edit}
          close={() => {}}
          members={false}
        />
      </div>
    )
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2" data-group-side={props.tab}>
      <div className="px-2 pt-2">
        <Tabs
          tabs={tabs}
          value={props.tab}
          onChange={props.setTab}
          label={t("bots.sidePanel")}
          full
          className="[&>*]:flex-auto [&>*]:px-1.5"
        />
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-1 pb-2">{body}</div>
    </div>
  )
}
