import type { GroupBoard } from "@sma1lboy/rove-core/bots/group.ts"
import {
  type BotGroup,
  type GroupMember,
  type GroupQuote,
  type GroupThread,
  type GroupTurn,
  memberLabel,
} from "@sma1lboy/rove-core/bots/group.ts"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "../bot-avatar.tsx"
import { t } from "../i18n/index.ts"
import type { Remembered } from "../lib/remembered.ts"
import { useRemembered } from "../lib/remembered.ts"
import { clock } from "../lib/when.ts"
import type { AppModel } from "../model.ts"
import { openTaskRow } from "../rail/rail-keys.ts"
import { useStore } from "../store.ts"
import { dialog, toast } from "../ui.ts"
import { BOT_AVATAR_ROW, BOT_SECTION as SECTION, BOT_HEAD as SECTION_HEAD, memberTone } from "../ui/bot.ts"
import { Button } from "../ui/button.tsx"
import { Chevron } from "../ui/chevron.tsx"
import { Mark } from "../ui/glyph.tsx"
import { Icon } from "../ui/icon.tsx"
import { EASE_COLORS, Fold } from "../ui/motion.tsx"
import { SectionPending } from "../ui/stale.tsx"
import { ActivityStrip, stopMember } from "./bot-group-activity.tsx"
import { BoardPane } from "./bot-group-board.tsx"
import { GroupComposer } from "./bot-group-composer.tsx"
import { dissolveGroup } from "./bot-group-dialog.tsx"
import { type GroupMsg, engineErrors, turnIn, typing } from "./bot-group-messages.ts"
import { SearchPane } from "./bot-group-search.tsx"
import { GroupStream, type StreamActions } from "./bot-group-stream.tsx"
import { OwnerAvatar, openOwnerLook } from "./bot-owner.tsx"

export type SideTab = "members" | "threads" | "board" | "search"
const COUNT = "font-normal tabular-nums"
const ROW = "-mx-2 flex min-h-11 items-center gap-1 rounded-md pr-1 transition-colors duration-120 hover:bg-accent/50"

export interface SideProps {
  model: AppModel
  group: BotGroup
  turn: GroupTurn | null
  queue?: GroupThread["queue"]
  tab: SideTab
  setTab: (tab: SideTab) => void
  thread: string | null
  setThread: (root: string | null) => void
  target: { ref: string } | null
  setTarget: (target: { ref: string } | null) => void
  task: (id: string) => TaskRow | undefined
  locale: string
  locked: boolean
  edit: () => void
  reload: () => void
  reveal: (ref: string) => void
  mention: (member: GroupMember) => void
  close?: () => void
  marked: readonly string[]
  board: Remembered<GroupBoard>
  threads: Remembered<{ threads: { root: string; quote: GroupQuote; count: number; at: number }[] }>
  cue: unknown
  act: StreamActions
}

const MEMBER_FAULT = {
  auth: "bots.memberAuth",
  timeout: "bots.memberTimedOut",
  declined: "bots.memberDeclined",
  answer: "bots.memberUnclear",
  engine: "bots.memberEngineError",
} as const

function Members(props: SideProps) {
  const { group, turn } = props
  const info = useRemembered<{ members: { taskId: string; role: string }[] }>(props.model, "bots.groupInfo", {
    id: group.id,
  })
  const busy = typing(turn)
  const broken = engineErrors(turn)
  return (
    <section className={SECTION} data-group-members="">
      <h3 className={SECTION_HEAD}>
        {t("bots.sideMembers")}
        <span className={COUNT}>{group.members.length + 1}</span>
      </h3>
      <ul className="m-0 flex list-none flex-col p-0">
        <li className="flex min-h-11 items-center gap-2.5 py-1.5" data-group-owner="">
          <OwnerAvatar className="block size-8 flex-none object-contain" />
          <span className="min-w-0 flex-auto truncate font-medium text-foreground">{t("bots.you")}</span>
          <span className="flex-none font-sans text-meta text-subtle-foreground">{t("bots.owner")}</span>
          <Button
            variant="icon"
            className="flex-none"
            aria-label={t("bots.ownerFace")}
            title={t("bots.ownerFace")}
            data-owner-face=""
            onClick={() => openOwnerLook(props.model)}
          >
            <Icon name="edit" size="md" />
          </Button>
        </li>
        {group.members.map((member) => {
          const task = props.task(member.taskId)
          const now = busy.some((m) => m.taskId === member.taskId)
          const role = info.value?.members.find((m) => m.taskId === member.taskId)?.role
          const state = now
            ? "bots.memberTyping"
            : !task
              ? "bots.memberUnavailable"
              : broken.has(member.taskId)
                ? MEMBER_FAULT[broken.get(member.taskId) ?? "engine"]
                : null
          const chat = t("bots.memberChat", { name: member.name })
          return (
            <li
              key={member.taskId}
              className={`group/member ${ROW}`}
              data-group-member={member.handle}
              data-member-act={now ? "typing" : ""}
            >
              <Button
                variant="row"
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-left"
                title={t("bots.memberMention", { name: member.name })}
                data-member-mention={member.handle}
                onClick={() => props.mention(member)}
              >
                <BotAvatar
                  task={task ?? { repo: member.id }}
                  action={now ? "working" : "idle"}
                  className={BOT_AVATAR_ROW}
                />
                <span className="min-w-0 flex-auto">
                  <span className="flex min-w-0 items-baseline gap-2">
                    <span className={`min-w-0 truncate font-medium ${memberTone(group.members, member.taskId)}`}>
                      {memberLabel(member)}
                    </span>
                    {state && (
                      <span
                        className={`flex-none font-sans text-meta ${now ? "text-primary" : "text-error"}`}
                        data-member-state={broken.has(member.taskId) && !now && task ? "engine-error" : ""}
                      >
                        {t(state)}
                      </span>
                    )}
                  </span>
                  {role && <span className="block truncate font-sans text-meta text-muted-foreground">{role}</span>}
                </span>
              </Button>
              {now && turn ? (
                <Button
                  variant="link"
                  className="flex-none"
                  aria-label={t("bots.stopOne", { name: member.name })}
                  onClick={() => stopMember(props.model, group.id, turn.seq, member, props.reload)}
                >
                  {t("bots.stopReplies")}
                </Button>
              ) : (
                task && (
                  <Button
                    variant="icon"
                    className="flex-none opacity-0 transition-opacity group-hover/member:opacity-100 focus-visible:opacity-100 touch:opacity-100"
                    aria-label={chat}
                    title={chat}
                    data-member-chat={member.handle}
                    onClick={() => openTaskRow(props.model, member.taskId)}
                  >
                    <Icon name="message" size="md" />
                  </Button>
                )
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function ThreadList(props: SideProps) {
  const list = props.threads.value?.threads ?? []
  if (!list.length) return null
  return (
    <section className={SECTION} data-group-threads="">
      <h3 className={SECTION_HEAD}>
        {t("bots.sideThreads")}
        <span className={COUNT}>{list.length}</span>
      </h3>
      <ul className="m-0 flex list-none flex-col p-0">
        {list.map((th) => (
          <li key={th.root} className={ROW}>
            <Button
              variant="row"
              className="flex min-w-0 flex-1 cursor-pointer flex-col items-start rounded-md px-2 py-1.5 text-left"
              data-thread-root={th.root}
              onClick={() => props.setThread(th.root)}
            >
              <span className="flex w-full min-w-0 items-baseline gap-2">
                <strong className="truncate font-medium text-foreground">
                  {th.quote.member?.name ?? t("bots.you")}
                </strong>
                <span className="flex-none font-sans text-meta text-subtle-foreground">
                  {t(th.count === 1 ? "bots.replyOne" : "bots.replyMany", { count: th.count })} · {clock(th.at)}
                </span>
              </span>
              <span className="w-full truncate font-sans text-meta text-muted-foreground">{th.quote.excerpt}</span>
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}

const THREAD_PAGE = 30

function ThreadPane(props: SideProps & { root: string }) {
  const { model, group, root } = props
  const read = useRemembered<{ root: string; quote: GroupQuote; turns: GroupTurn[] }>(
    model,
    "bots.groupThreadRead",
    { id: group.id, root },
    { cue: props.turn?.thread === root ? props.cue : null },
  )
  const thread: GroupThread = { group, turn: props.turn, queue: props.queue }
  const [reply, setReply] = useState<GroupMsg | null>(null)
  const [earlier, setEarlier] = useState<{ turns: GroupTurn[]; more: boolean; gap?: boolean }>({
    turns: [],
    more: true,
  })
  const box = useRef<HTMLDivElement>(null)
  const latest = read.value?.turns ?? []
  const seen = new Set(latest.map((x) => x.seq))
  const live = turnIn(props.turn, root)
  const turns = earlier.gap
    ? earlier.turns
    : [...earlier.turns.filter((x) => !seen.has(x.seq)), ...latest.filter((x) => x.seq !== live?.seq)]
  if (live && !earlier.gap) turns.push(live)
  const page = (args: { before: number } | { after: number }) =>
    model.client.request<{ turns: GroupTurn[] }>("bots.groupThreadRead", { id: group.id, root, ...args })
  const later = async () => {
    const got = await page({ after: turns.at(-1)?.seq ?? 0 }).catch(() => null)
    if (!got) return toast(t("bots.jumpFailed"))
    const joined = got.turns.length < THREAD_PAGE || got.turns.some((x) => seen.has(x.seq))
    setEarlier((now) => ({ ...now, turns: [...now.turns, ...got.turns], gap: !joined }))
  }
  const more = !!read.value && latest.length >= THREAD_PAGE && earlier.more
  const loading = useRef(false)
  const older = async (): Promise<boolean> => {
    const first = turns[0]?.seq
    if (!more || !first || loading.current) return false
    loading.current = true
    try {
      const got = await page({ before: first })
      setEarlier((now) => ({ ...now, turns: [...got.turns, ...now.turns], more: got.turns.length >= THREAD_PAGE }))
      return got.turns.length > 0
    } catch {
      return false
    } finally {
      loading.current = false
    }
  }
  const target = props.target
  const ready = !!read.value
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-run per target request and per loaded page
  useEffect(() => {
    if (!target || !ready) return
    const el = box.current?.querySelector(`[data-msg="${CSS.escape(target.ref)}"]`)
    if (el) {
      el.scrollIntoView({ block: "center", behavior: "smooth" })
      el.setAttribute("data-flash", "")
      window.setTimeout(() => el.removeAttribute("data-flash"), 1600)
      props.setTarget(null)
      return
    }
    const seq = Number.parseInt(target.ref, 10)
    const far = seq < (turns[0]?.seq ?? 0) && more && !earlier.gap
    const went = far
      ? page({ before: seq + THREAD_PAGE / 2 }).then((got) => {
          const found = got.turns.some((x) => x.seq === seq)
          if (found) setEarlier({ turns: got.turns, more: got.turns.length >= THREAD_PAGE, gap: true })
          return found
        })
      : older()
    void went
      .catch(() => false)
      .then((ok) => {
        if (ok) return
        props.setTarget(null)
        toast(t("bots.quoteMissing"))
      })
  }, [target, ready, turns.length, turns[0]?.seq])
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-group-thread={root}>
      {!read.value ? (
        <SectionPending {...read} onRetry={read.reload} rows={3} />
      ) : (
        <>
          <Button
            variant="row"
            className="mx-2 mt-2 cursor-pointer border-l-2 border-border pl-2 text-left text-body text-muted-foreground hover:border-primary hover:text-foreground"
            data-thread-root-quote={root}
            onClick={() => props.reveal(root)}
          >
            <strong className="block text-meta font-semibold text-foreground">
              {read.value.quote.member?.name ?? t("bots.you")}
            </strong>
            {read.value.quote.excerpt}
          </Button>
          <div ref={box} className="mt-2 min-h-0 flex-1 overflow-y-auto border-t-hairline border-border pb-2">
            {more && (
              <Button variant="link" className="mx-auto block" data-thread-older="" onClick={() => void older()}>
                {t("transcript.older")}
              </Button>
            )}
            <GroupStream
              turns={turns}
              task={props.task}
              locale={props.locale}
              act={{ ...props.act, thread: undefined, reply: setReply }}
              counts={{ quoted: new Map(), threads: new Map() }}
              members={props.group.members}
            />
            {earlier.gap && (
              <Button variant="link" className="mx-auto block" data-thread-later="" onClick={() => void later()}>
                {t("bots.peekNewer")}
              </Button>
            )}
          </div>
        </>
      )}
      <div className="flex flex-none flex-col px-2 pb-1">
        <ActivityStrip model={model} id={group.id} turn={live} task={props.task} reload={props.reload} />
        <GroupComposer
          model={model}
          thread={thread}
          disabled={false}
          reload={() => {
            setEarlier({ turns: [], more: true })
            read.reload()
            props.reload()
          }}
          inThread={root}
          reply={reply}
          clearReply={() => setReply(null)}
          quoteBack={(q) =>
            setReply({
              ref: q.ref,
              seq: Number.parseInt(q.ref, 10),
              who: q.member ?? null,
              state: "said",
              text: q.excerpt,
            })
          }
        />
      </div>
    </div>
  )
}

function Manage(props: SideProps) {
  const [rules, setRules] = useState(false)
  return (
    <section className={`${SECTION} pb-4`} data-group-manage="">
      <h3 className={SECTION_HEAD}>{t("bots.sideManage")}</h3>
      <Button
        variant="row"
        aria-expanded={rules}
        onClick={() => setRules(!rules)}
        hit="roomy"
        className={`flex items-center gap-1 font-sans text-meta text-muted-foreground hover:text-foreground ${EASE_COLORS}`}
      >
        <Chevron right={!rules} />
        {t("bots.sideRules")}
      </Button>
      <Fold open={rules}>
        <p className="m-0 pt-1.5 pl-3.5 font-sans text-meta text-muted-foreground">{t("bots.groupRules")}</p>
      </Fold>
      <div className="flex flex-wrap gap-2 pt-2">
        <Button size="sm" disabled={props.locked} data-group-edit="" onClick={props.edit}>
          {t("bots.editGroup")}
        </Button>
        <Button
          size="sm"
          tone="dangerQuiet"
          disabled={props.locked}
          onClick={() => dissolveGroup(props.model, props.group)}
        >
          {t("bots.dissolve")}
        </Button>
      </div>
    </section>
  )
}

export function GroupSide(props: SideProps) {
  const inThread = props.tab === "threads" && props.thread
  const search = props.tab === "search"
  const body = useRef<HTMLDivElement>(null)
  const toBoard = props.tab === "board"
  const first = props.marked[0]
  useEffect(() => {
    if (toBoard && !first) body.current?.querySelector("[data-group-board]")?.scrollIntoView({ block: "start" })
  }, [toBoard, first])
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-group-side={inThread ? "threads" : props.tab}>
      {(props.close || inThread || search) && (
        <div className="flex min-h-12 flex-none items-center gap-1 border-b-hairline border-border px-3.5 py-1.5">
          {(inThread || search) && (
            <Button
              variant="icon"
              className="-ml-1.5"
              aria-label={t("bots.sideBack")}
              title={t("bots.sideBack")}
              data-thread-back=""
              onClick={() => (search ? props.setTab("members") : props.setThread(null))}
            >
              <Mark is="back" />
            </Button>
          )}
          <strong className="min-w-0 flex-1 truncate text-title font-semibold">
            {t(inThread ? "bots.threadTitle" : search ? "bots.searchTitle" : "bots.sideTitle")}
          </strong>
          {props.close && (
            <Button
              variant="icon"
              className="-mr-1.5"
              aria-label={t("bots.sideClose")}
              title={t("bots.sideClose")}
              data-group-side-close=""
              onClick={props.close}
            >
              <Mark is="x" />
            </Button>
          )}
        </div>
      )}
      {inThread ? (
        <ThreadPane key={inThread} {...props} root={inThread} />
      ) : search ? (
        <SearchPane
          model={props.model}
          group={props.group}
          locale={props.locale}
          open={props.reveal}
          gone={props.reload}
        />
      ) : (
        <div ref={body} className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          <Members {...props} />
          <BoardPane
            model={props.model}
            id={props.group.id}
            read={props.board}
            locale={props.locale}
            reveal={props.reveal}
            marked={props.marked}
            hand={props.act.handItem}
            openSent={props.act.openSent}
            sentNames={props.act.sentNames}
          />
          <ThreadList {...props} />
          <Manage {...props} />
        </div>
      )}
    </div>
  )
}

export function useStepAside(open: boolean, setOpen: (open: boolean) => void): void {
  const over = useStore(dialog)
  const resume = useRef(false)
  useLayoutEffect(() => {
    if (over && open) {
      resume.current = true
      setOpen(false)
    } else if (!over && resume.current) {
      resume.current = false
      setOpen(true)
    }
  }, [over, open, setOpen])
}
