import { BOARD_ITEMS, type GroupBoard } from "@sma1lboy/rove-core/bots/group.ts"
import {
  type GroupMember,
  type GroupQuote,
  type GroupThread,
  type GroupTurn,
  groupBusy,
} from "@sma1lboy/rove-core/bots/group.ts"
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react"
import { t, useLocale } from "../i18n/index.ts"
import { everyVisible } from "../lib/every-visible.ts"
import { requestRemembered, useRemembered } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { useTaskRepos } from "../mods/pages-kit.ts"
import { useNarrow } from "../shell/layout.ts"
import { useStore } from "../store.ts"
import { getDraft, setDraft } from "../terminal/term-drafts.ts"
import { dialog, groupAt, toast } from "../ui.ts"
import { Button } from "../ui/button.tsx"
import { JumpToLatest } from "../ui/chat-composer.tsx"
import { Sheet } from "../ui/sheet.tsx"
import { PANE } from "../ui/shell.ts"
import { Pending, SectionPending } from "../ui/stale.tsx"
import { CHAT, CHAT_THREAD } from "../ui/transcript.ts"
import { ActivityStrip, stopMember } from "./bot-group-activity.tsx"
import { boardFailed } from "./bot-group-board.tsx"
import { GroupComposer, groupDraftKey } from "./bot-group-composer.tsx"
import { GroupDialog } from "./bot-group-dialog.tsx"
import { EmptyGroup, GoneDraft } from "./bot-group-empty.tsx"
import { followUpDialog } from "./bot-group-followup.tsx"
import { type HandSource, handOffDialog, sentNames } from "./bot-group-handoff.tsx"
import { GroupBack, GroupHead } from "./bot-group-head.tsx"
import {
  type GroupMsg,
  forgetGroup,
  keepGroup,
  keptGroup,
  turnIn,
  typing,
  useGroupTurns,
} from "./bot-group-messages.ts"
import { type Taken, tookToast } from "./bot-group-offer.tsx"
import { usePeek } from "./bot-group-peek.ts"
import { forgetSearch } from "./bot-group-search.tsx"
import { GroupSide, type SideTab, useStepAside } from "./bot-group-side.tsx"
import { GroupStream, type StreamActions, quotedIndex } from "./bot-group-stream.tsx"
import { groupsChanged } from "./bot-groups.ts"
import { loadOwnerFace, openOwnerLook } from "./bot-owner.tsx"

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
  const waiting = busy || !!thread?.queue?.some((q) => !q.state)
  const writing = typing(turn).length > 0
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
  const main = history.turns.filter((x) => !x.thread).map(settledOnly)
  const shown = turn && settledOnly(turn)
  const first = main[0]?.seq
  const cue = turn ? `${turn.seq}:${turn.replies.filter((r) => r.state !== "pending").length}` : "0"
  const boardCue = turn ? `${turn.seq}:${turn.replies.reduce((n, r) => n + (r.board?.length ?? 0), 0)}` : "0"
  const threadCue = Math.max(0, ...history.turns.filter((x) => x.thread).map((x) => x.seq))
  const board = useRemembered<GroupBoard>(model, "bots.boardRead", { id }, { cue: boardCue })
  const names = sentNames(tasks, useTaskRepos(model), board.value?.sent ?? [])
  const pending = (board.value?.items ?? []).filter((item) => !item.done)
  const boardCount = { todo: pending.filter((item) => item.kind === "todo").length, open: pending.length }
  const threads = useRemembered<Threads>(model, "bots.groupThreads", { id }, { cue: threadCue })
  useEffect(() => {
    if (waiting) return everyVisible(writing ? 350 : 900, read.reload)
    const again = () => {
      read.reload()
      board.reload()
      threads.reload()
    }
    window.addEventListener("focus", again)
    return () => window.removeEventListener("focus", again)
  }, [waiting, writing, read.reload, board.reload, threads.reload])
  const threadCounts = new Map((threads.value?.threads ?? []).map((th) => [th.root, th.count]))

  useEffect(() => loadOwnerFace(model), [model])
  const [sideOpen, setSideOpen] = useState(sideDefault)
  const [tab, setTab] = useState<SideTab>("members")
  const [openThread, setThread] = useState<string | null>(null)
  const backTo = useRef<SideTab>("members")
  const [target, setTarget] = useState<{ ref: string } | null>(null)
  const [sheet, setSheet] = useState(false)
  useStepAside(sheet, setSheet)
  const [reply, setReply] = useState<GroupMsg | null>(null)
  const [marked, setMarked] = useState<readonly string[]>([])
  const field = useRef<HTMLTextAreaElement>(null)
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

  const scroll = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const top = useRef(0)
  const [away, setAway] = useState(false)
  useLayoutEffect(() => {
    const box = scroll.current
    const body = list.current
    if (!box || !body) return
    const pin = () => {
      if (follow.current) box.scrollTop = box.scrollHeight
    }
    pin()
    const observer = new ResizeObserver(pin)
    observer.observe(body)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    if (follow.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight
  })
  const toLatest = () => {
    const box = scroll.current
    if (!box) return
    follow.current = true
    setAway(false)
    box.scrollTop = box.scrollHeight
  }
  const older = async () => {
    const box = scroll.current
    const height = box?.scrollHeight ?? 0
    const ok = await (peek.view ? peek.more(true) : history.older())
    requestAnimationFrame(() => {
      if (box && !follow.current) box.scrollTop += box.scrollHeight - height
    })
    return ok
  }
  const flash = (el: Element, behavior: ScrollBehavior = "smooth") => {
    follow.current = false
    el.scrollIntoView({ block: "center", behavior })
    el.setAttribute("data-flash", "")
    window.setTimeout(() => el.removeAttribute("data-flash"), 1600)
  }
  const find = (ref: string) => list.current?.querySelector(`[data-msg="${CSS.escape(ref)}"]`)
  const filled = useRef(0)
  const thin = !!turn && main.length < 3 && history.more && filled.current < 10
  useEffect(() => {
    if (!thin) return
    filled.current++
    void history.older()
  }, [thin, history.older])
  const peek = usePeek(model, id)
  const was = useRef<number | null>(null)
  const peeked = peek.view?.ref
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per opened message
  useLayoutEffect(() => {
    const el = peeked && find(peeked)
    if (el) flash(el, "auto")
  }, [peek.view?.ref, peek.view === null])
  const seen = !peek.view
    ? main
    : peek.view.newer || !first
      ? peek.view.turns
      : [...peek.view.turns.filter((x) => x.seq < first), ...main]
  const unpeek = () => {
    const back = was.current
    peek.close()
    follow.current = back === null
    requestAnimationFrame(() => {
      const box = scroll.current
      if (box) box.scrollTop = back ?? box.scrollHeight
      setAway(back !== null)
    })
  }
  const reveal = async (ref: string) => {
    const el = find(ref)
    if (el) return flash(el)
    const from = tab
    const at = follow.current ? null : (scroll.current?.scrollTop ?? null)
    const got = await peek.open(ref)
    if (got === "missing" || got === "failed")
      return toast(t(got === "missing" ? "bots.quoteMissing" : "bots.jumpFailed"))
    if (got === "shown" && !peek.view) was.current = at
    if (typeof got !== "object") return
    backTo.current = from === "search" ? "search" : "members"
    setThread(got.thread)
    setTarget({ ref })
    side("threads")
  }
  const hand = (source: HandSource) => {
    if (source.item) setTab("board")
    if (group) dialog.set(handOffDialog({ model, id, source, members: group.members, done: board.reload }))
  }
  const act: StreamActions = {
    offer: (m, picks) =>
      void model.client
        .request<Partial<Taken>>(picks ? "bots.offerTake" : "bots.offerDecline", {
          id,
          ref: m.ref,
          ...(picks && { picks }),
        })
        .then((took) => picks && tookToast(took))
        .catch(() => toast(t("bots.offerBusy"), "error"))
        .finally(() => {
          read.reload()
          board.reload()
          void history.again(m.seq + 1).catch(() => {})
        }),
    hand: (m) => hand({ from: m.ref, text: m.text }),
    handItem: (item) => hand({ item: item.id, text: [item.text, item.url].filter(Boolean).join("\n") }),
    room: board.value && Math.max(0, BOARD_ITEMS - board.value.items.length),
    sent: board.value?.sent,
    sentNames: names,
    openSent: (h) =>
      group && dialog.set(followUpDialog({ model, group, h, all: board.value?.sent ?? [], names, locale })),
    reply: (m) => {
      setReply(m)
      field.current?.focus()
    },
    thread: (m) => {
      setThread(m.ref)
      side("threads")
    },
    board: (m) =>
      void model.client
        .request<{ same?: boolean }>("bots.boardAdd", {
          id,
          kind: "point",
          text: m.text.replace(/\s+/g, " ").trim().slice(0, 280),
          from: m.ref,
        })
        .then((res) => toast(t(res.same ? "bots.boardSame" : "bots.addedToBoard")))
        .catch((err: unknown) => toast(boardFailed(err), "error"))
        .finally(board.reload),
    reveal: (ref) => void reveal(ref),
    stop: (m) => m.who && stopMember(model, id, m.seq, m.who, read.reload),
    me: () => openOwnerLook(model),
    boardItems: (ids) => {
      setMarked(ids)
      side("board")
    },
  }
  const asked = useStore(groupAt)
  const landed = !!turn && asked?.group === id
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when the group asked for is on screen
  useEffect(() => {
    if (!landed || !asked) return
    groupAt.set(null)
    if (asked.item) act.boardItems?.([asked.item])
    else if (asked.from) void reveal(asked.from)
  }, [landed])
  const mention = (member: GroupMember) => {
    const key = groupDraftKey(id)
    const now = getDraft(key)
    setDraft(key, `${now && !/\s$/.test(now) ? `${now} ` : now}@${member.handle} `)
    if (sheetSide) setSheet(false)
    requestAnimationFrame(() => field.current?.focus())
  }
  const edit = () => group && dialog.set(<GroupDialog model={model} group={group} saved={read.reload} />)
  const reload = () => {
    was.current = null
    if (peek.view) unpeek()
    follow.current = true
    read.reload()
  }
  const sideProps = group && {
    model,
    group,
    turn: shown,
    queue: thread?.queue,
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
    <div className={`${PANE} flex-row`} data-group-chat="">
      <div className={`${CHAT} min-w-0`} data-bot="">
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
        <div
          className={CHAT_THREAD}
          ref={scroll}
          onScroll={(e) => {
            const el = e.currentTarget
            const near = el.scrollHeight - el.scrollTop - el.clientHeight < 50
            if (near || el.scrollTop < top.current) follow.current = near && !peek.view
            top.current = el.scrollTop
            setAway(!follow.current)
          }}
        >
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
              />
            )}
            {peek.view?.newer && (
              <Button variant="link" className="mx-auto block" data-peek-newer="" onClick={() => void peek.more(false)}>
                {t("bots.peekNewer")}
              </Button>
            )}
          </div>
        </div>
        {thread && (
          <div className="mx-auto flex w-full max-w-3xl flex-col px-2 pb-1">
            {peek.view ? (
              <JumpToLatest label={t("bots.peekBack")} onClick={unpeek} />
            ) : (
              away && <JumpToLatest label={t("chatbar.latest")} onClick={toLatest} />
            )}
            <ActivityStrip model={model} id={id} turn={turnIn(shown)} task={task} reload={read.reload} />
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
