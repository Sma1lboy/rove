import { type GroupQuote, type GroupThread, type GroupTurn, groupBusy } from "@sma1lboy/rove-core/bots/group.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { JumpToLatest } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { Sheet } from "@sma1lboy/rove-ui/sheet.tsx"
import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { t, useLocale } from "../i18n/index.ts"
import { requestRemembered, useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { useTaskRepos } from "../mods/pages-kit.ts"
import { useNarrow } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import { getDraft, setDraft } from "../terminal/composer/term-drafts.ts"
import { groupAt } from "../ui.ts"
import { GROUP_CARD, GROUP_FRAME } from "../ui/chat/bot.ts"
import { CHAT, CHAT_DOCK_WIDTH, CHAT_JUMP, CHAT_THREAD } from "../ui/chat/transcript.ts"
import { Pending, SectionPending } from "../ui/controls/stale.tsx"
import { useGroupActions } from "./bot-group-actions.tsx"
import { ActivityStrip } from "./bot-group-activity.tsx"
import type { ShownBoard } from "./bot-group-board.tsx"
import { GroupComposer, groupDraftKey } from "./bot-group-composer.tsx"
import { EmptyGroup, GoneDraft } from "./bot-group-empty.tsx"
import { sentNames } from "./bot-group-handoff.tsx"
import { GroupBack, GroupHead } from "./bot-group-head.tsx"
import {
  type GroupMsg,
  forgetGroup,
  keepGroup,
  keptGroup,
  turnIn,
  typing,
  useGroupTurns,
  withRunAsks,
} from "./bot-group-messages.ts"
import { useGroupScroll } from "./bot-group-peek.ts"
import { forgetSearch } from "./bot-group-search.tsx"
import { GroupSide, type SideTab, useStepAside } from "./bot-group-side.tsx"
import { GroupStream, quotedIndex } from "./bot-group-stream.tsx"
import { followGroup, groupsChanged } from "./bot-groups.ts"
import { loadOwnerFace } from "./bot-owner.tsx"
import { groupSending, sendingMsgs } from "./group-sending.ts"

const SIDE_KEY = "rove.web.group.side"
type Threads = { threads: { root: string; quote: GroupQuote; count: number; at: number }[] }

const WIDE = "(min-width: 1100px)"

function useWide(): boolean {
  return useSyncExternalStore(
    (change) => {
      const query = window.matchMedia(WIDE)
      query.addEventListener("change", change)
      return () => query.removeEventListener("change", change)
    },
    () => window.matchMedia(WIDE).matches,
  )
}

const sideDefault = () => localStorage.getItem(SIDE_KEY) === "1"

export function GroupChat({ model, id, back }: { model: AppModel; id: string; back: () => void }) {
  const tasks = useStore(model.tasks)?.tasks ?? []
  const task = (taskId: string) => tasks.find((row) => row.id === taskId)
  const locale = useLocale()
  const narrow = useNarrow()
  const roomy = useWide()
  const sheetSide = narrow || !roomy
  const read = useRemembered<GroupThread>(model, "bots.groupRead", { id })
  const [kept] = useState(() => keptGroup(id)?.thread)
  const thread = (!read.failed && (read.value ?? kept)) || null
  const stale = read.stale || !read.value
  const { group } = thread ?? {}
  const turn = thread?.turn ?? null
  const gone = read.failed && /Unknown group/.test(read.error ?? "")
  const busy = groupBusy(turn)
  const seq = turn?.seq
  // biome-ignore lint/correctness/useExhaustiveDependencies: the rail's preview line follows each turn
  useEffect(() => {
    groupsChanged()
  }, [seq, busy])
  const runs = thread?.runs
  const waiting = busy || !!thread?.queue?.some((q) => !q.state) || !!runs?.length
  const writing = typing(turn, runs).length > 0
  const history = useGroupTurns(model, id, turn)
  const settled = !stale && !busy && !history.pending
  // biome-ignore lint/correctness/useExhaustiveDependencies: written once per settled turn
  useEffect(() => {
    if (gone) forgetSearch(id)
    if (gone) forgetGroup(id)
    else if (settled && read.value) keepGroup(id, read.value, history.turns)
  }, [id, gone, settled, seq, history.turns.length])
  const settledOnly = (x: GroupTurn): GroupTurn =>
    stale && groupBusy(x) ? { ...x, replies: x.replies.filter((r) => r.state !== "pending") } : x
  const main = history.turns.filter((x) => !x.thread).map((x) => withRunAsks(settledOnly(x), runs))
  const shown = turn && settledOnly(turn)
  const first = main[0]?.seq
  const cue = turn ? `${turn.seq}:${turn.replies.filter((r) => r.state !== "pending").length}` : "0"
  const boardCue = turn ? `${turn.seq}:${turn.replies.reduce((n, r) => n + (r.board?.length ?? 0), 0)}` : "0"
  const threadCue = Math.max(0, ...history.turns.filter((x) => x.thread).map((x) => x.seq))
  const board = useRemembered<ShownBoard>(model, "bots.boardRead", { id }, { cue: boardCue })
  const names = sentNames(tasks, useTaskRepos(model), board.value?.sent ?? [])
  const pending = (board.value?.items ?? []).filter((item) => !item.done)
  const boardCount = { todo: pending.filter((item) => item.kind === "todo").length, open: pending.length }
  const threads = useRemembered<Threads>(model, "bots.groupThreads", { id }, { cue: threadCue })
  useEffect(
    () =>
      followGroup({ waiting, writing }, read.reload, () => {
        read.reload()
        board.reload()
        threads.reload()
      }),
    [waiting, writing, read.reload, board.reload, threads.reload],
  )
  const threadCounts = new Map((threads.value?.threads ?? []).map((th) => [th.root, th.count]))

  useEffect(() => loadOwnerFace(model), [model])
  const [sideOpen, setSideOpen] = useState(sideDefault)
  const [tab, setTab] = useState<SideTab>("members")
  const [openThread, setThread] = useState<string | null>(null)
  const [process, setProcess] = useState<string | null>(null)
  const backTo = useRef<SideTab>("members")
  const [target, setTarget] = useState<{ ref: string } | null>(null)
  const [sheet, setSheet] = useState(false)
  useStepAside(sheet, setSheet)
  const [reply, setReply] = useState<GroupMsg | null>(null)
  const [marked, setMarked] = useState<readonly string[]>([])
  const field = useRef<HTMLTextAreaElement>(null)
  const sending = useStore(groupSending).filter((one) => one.id === id && one.thread === undefined && !one.toQueue)
  const side = (next?: SideTab) => {
    if (sheetSide) {
      if (next) setTab(next)
      setSheet(true)
      return
    }
    const open = next ? true : !sideOpen
    if (next) setTab(next)
    setSideOpen(open)
    localStorage.setItem(SIDE_KEY, open ? "1" : "0")
  }

  const { scroll, list, away, peek, seen, toLatest, older, unpeek, reveal, scrolls, resetForReload } = useGroupScroll({
    model,
    id,
    turn,
    main,
    first,
    historyMore: history.more,
    loadOlder: history.older,
    sending: sending.length,
    onOpenThread: (root, ref) => {
      backTo.current = tab === "search" ? "search" : "members"
      setThread(root)
      setTarget({ ref })
      side("threads")
    },
  })

  const { act, mention, edit } = useGroupActions({
    model,
    id,
    group,
    board: board.value,
    names,
    locale,
    sheetSide,
    field,
    setTab,
    setThread,
    setSheet,
    setReply,
    setMarked,
    side,
    reveal,
    reloadRead: read.reload,
    reloadBoard: board.reload,
    reloadHistoryAt: history.again,
  })

  const asked = useStore(groupAt)
  const landed = !!turn && asked?.group === id
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when the group asked for is on screen
  useEffect(() => {
    if (!landed || !asked) return
    groupAt.set(null)
    if (asked.item) act.boardItems?.([asked.item])
    else if (asked.from) void reveal(asked.from)
  }, [landed])

  const reload = () => {
    resetForReload()
    read.reload()
  }
  const sideProps = group && {
    model,
    group,
    turn: shown,
    queue: thread?.queue,
    runs,
    process,
    openProcess: (taskId: string) => {
      setProcess(taskId)
      side("process")
    },
    tab,
    setTab: (next: SideTab) => {
      setTab(next)
      setMarked([])
      if (next !== "threads") setThread(null)
    },
    thread: openThread,
    setThread: (root: string | null) => {
      setThread(root)
      setTab(root ? "threads" : backTo.current)
      backTo.current = "members"
    },
    mention,
    marked,
    ...(!sheetSide && { close: () => side() }),
    target,
    setTarget,
    task,
    locale,
    locked: busy || stale,
    edit,
    reload: read.reload,
    reveal: (ref: string) => {
      if (sheetSide) setSheet(false)
      void reveal(ref)
    },
    board,
    threads,
    cue,
    act,
  }
  return (
    <div className={GROUP_FRAME} data-group-chat="">
      {group ? (
        <GroupHead
          model={model}
          group={group}
          locked={busy || stale}
          saved={read.reload}
          back={back}
          side={side}
          sideOpen={sheetSide ? sheet : sideOpen}
          board={boardCount}
        />
      ) : (
        <GroupBack back={back} />
      )}
      <div className={GROUP_CARD}>
        <div className={`${CHAT} min-w-0`} data-bot="">
          <div className={CHAT_THREAD} ref={scroll} {...scrolls} data-quote-to={groupDraftKey(id)}>
            <div ref={list} className="mx-auto w-full max-w-3xl pt-3 pb-2">
              {!group &&
                (gone ? (
                  <div className="mx-auto my-10 flex max-w-80 flex-col items-center gap-3 px-4 text-center">
                    <p className="m-0 text-muted-foreground">{t("bots.groupGone")}</p>
                    <GoneDraft text={getDraft(groupDraftKey(id))} />
                  </div>
                ) : (
                  <SectionPending {...read} onRetry={read.reload} />
                ))}
              {thread && !turn && (
                <EmptyGroup
                  thread={thread}
                  task={task}
                  edit={edit}
                  fill={(text) => {
                    const key = groupDraftKey(id)
                    const now = getDraft(key)
                    setDraft(key, now.trim() ? `${now.replace(/\s+$/, "")} ${text}` : text)
                    field.current?.focus()
                  }}
                />
              )}
              {turn && history.pending && <Pending rows={6} />}
              {(peek.view ? peek.view.older : history.more) && !gone && (
                <Button variant="link" className="mx-auto block" onClick={() => void older()}>
                  {t("transcript.older")}
                </Button>
              )}
              {!gone && (
                <GroupStream
                  turns={seen}
                  task={task}
                  locale={locale}
                  act={act}
                  counts={{ quoted: quotedIndex(seen), threads: threadCounts }}
                  members={group?.members}
                  sending={peek.view ? undefined : sendingMsgs(sending, id, undefined)}
                />
              )}
              {peek.view?.newer && (
                <Button
                  variant="link"
                  className="mx-auto block"
                  data-peek-newer=""
                  onClick={() => void peek.more(false)}
                >
                  {t("bots.peekNewer")}
                </Button>
              )}
            </div>
          </div>
          {thread && (
            <div className={`mx-auto flex w-full ${CHAT_DOCK_WIDTH} flex-col px-1`}>
              {peek.view ? (
                <JumpToLatest label={t("bots.peekBack")} onClick={unpeek} />
              ) : (
                away && (
                  <div className={CHAT_JUMP}>
                    <JumpToLatest label={t("chatbar.latest")} onClick={toLatest} />
                  </div>
                )
              )}
              <ActivityStrip model={model} id={id} turn={turnIn(shown)} runs={runs} task={task} reload={read.reload} />
              <GroupComposer
                model={model}
                thread={thread}
                disabled={stale}
                confirm={() => requestRemembered<GroupThread>(model, "bots.groupRead", { id })}
                reload={reload}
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
                fieldRef={field}
              />
            </div>
          )}
        </div>
        {sideProps && !sheetSide && sideOpen && (
          <aside
            className="flex w-80 flex-none flex-col border-l-hairline border-border motion-safe:animate-fade-in"
            aria-label={t("bots.sidePanel")}
          >
            <GroupSide {...sideProps} />
          </aside>
        )}
      </div>
      {sideProps && sheetSide && sheet && (
        <Sheet label={t("bots.sidePanel")} title={sideProps.group.name} onClose={() => setSheet(false)}>
          {() => (
            <div className="flex min-h-0 flex-col">
              <GroupSide {...sideProps} />
            </div>
          )}
        </Sheet>
      )}
    </div>
  )
}
