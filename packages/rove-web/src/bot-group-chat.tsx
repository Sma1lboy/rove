import { BOARD_ITEMS, type GroupBoard } from "@sma1lboy/rove-core/bots/group.ts"
import {
  type GroupMember,
  type GroupQuote,
  type GroupThread,
  type GroupTurn,
  groupBusy,
} from "@sma1lboy/rove-core/bots/group.ts"
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "./bot-avatar.tsx"
import { ActivityStrip, stopMember } from "./bot-group-activity.tsx"
import { boardFailed } from "./bot-group-board.tsx"
import { GroupComposer, groupDraftKey } from "./bot-group-composer.tsx"
import { GroupDialog } from "./bot-group-dialog.tsx"
import { type HandSource, handOffDialog, openSent } from "./bot-group-handoff.tsx"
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
import { GroupSide, type SideTab, useStepAside } from "./bot-group-side.tsx"
import { GroupStream, type StreamActions, quotedIndex } from "./bot-group-stream.tsx"
import { groupsChanged } from "./bot-groups.ts"
import { loadOwnerFace, openOwnerLook } from "./bot-owner.tsx"
import { everyVisible } from "./every-visible.ts"
import { t, useLocale } from "./i18n/index.ts"
import { useNarrow } from "./layout.ts"
import type { AppModel } from "./model.ts"
import { requestRemembered, useRemembered } from "./remembered.ts"
import { useStore } from "./store.ts"
import { getDraft, setDraft } from "./term-drafts.ts"
import { dialog, toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { JumpToLatest } from "./ui/chat-composer.tsx"
import { CHIPS_ROW, chipClass } from "./ui/form.ts"
import { Sheet } from "./ui/sheet.tsx"
import { PANE } from "./ui/shell.ts"
import { Pending, SectionPending } from "./ui/stale.tsx"
import { CHAT, CHAT_THREAD } from "./ui/transcript.ts"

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

function EmptyGroup(props: {
  thread: GroupThread
  task: (id: string) => TaskRow | undefined
  fill: (text: string) => void
  edit: () => void
}) {
  const { group } = props.thread
  const off = group.members.filter((m) => !props.task(m.taskId))
  const first = group.members.find((m) => props.task(m.taskId))
  const examples = [t("bots.exampleAll"), ...(first ? [t("bots.exampleOne", { handle: first.handle })] : [])]
  return (
    <div className="mx-auto my-10 flex max-w-md flex-col items-center gap-4 px-4 text-center" data-group-empty="">
      <ul className="m-0 flex list-none flex-wrap justify-center gap-4 p-0">
        {group.members.map((m) => {
          const task = props.task(m.taskId)
          return (
            <li key={m.taskId} className="flex w-16 flex-col items-center gap-1" data-member-off={!task || undefined}>
              <BotAvatar
                task={task ?? { repo: m.id }}
                className={`block size-10 object-contain ${task ? "" : "opacity-50 grayscale"}`}
              />
              <span className="w-full truncate text-meta text-foreground">{m.name}</span>
              <span className="text-meta text-subtle-foreground">
                {t(task ? "bots.memberIdle" : "bots.memberUnavailable")}
              </span>
            </li>
          )
        })}
      </ul>
      <p className="m-0 text-body text-muted-foreground">{t("bots.emptyHow")}</p>
      <div className={`${CHIPS_ROW} justify-center`}>
        {examples.map((text) => (
          <Button
            key={text}
            variant="row"
            data-group-example=""
            className={`${chipClass()} cursor-pointer font-sans`}
            onClick={() => props.fill(text)}
          >
            {text}
          </Button>
        ))}
      </div>
      {off.length > 0 && (
        <Button variant="link" onClick={props.edit}>
          {t("bots.editGroup")}
        </Button>
      )}
    </div>
  )
}

function GoneDraft({ text }: { text: string }) {
  if (!text.trim()) return null
  const copy = () =>
    void navigator.clipboard.writeText(text).then(
      () => toast(t("bots.copied")),
      () => {},
    )
  return (
    <div className="flex w-full flex-col items-center gap-2" data-gone-draft="">
      <p className="m-0 text-meta text-subtle-foreground">{t("bots.goneDraft")}</p>
      <p className="m-0 w-full select-text whitespace-pre-wrap break-words rounded-md bg-secondary px-3 py-2 text-left text-body text-foreground">
        {text}
      </p>
      <Button onClick={copy}>{t("bots.copy")}</Button>
    </div>
  )
}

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
    if (gone) forgetGroup(id)
    else if (settled && read.value) keepGroup(id, read.value, history.turns)
  }, [id, gone, settled, seq, history.turns.length])
  const settledOnly = (x: GroupTurn): GroupTurn =>
    stale && groupBusy(x) ? { ...x, replies: x.replies.filter((r) => r.state !== "pending") } : x
  const main = history.turns.filter((x) => !x.thread).map(settledOnly)
  const shown = turn && settledOnly(turn)
  const cue = turn ? `${turn.seq}:${turn.replies.filter((r) => r.state !== "pending").length}` : "0"
  const boardCue = turn ? `${turn.seq}:${turn.replies.reduce((n, r) => n + (r.board?.length ?? 0), 0)}` : "0"
  const threadCue = Math.max(0, ...history.turns.filter((x) => x.thread).map((x) => x.seq))
  const board = useRemembered<GroupBoard>(model, "bots.boardRead", { id }, { cue: boardCue })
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
    const ok = await history.older()
    requestAnimationFrame(() => {
      if (box && !follow.current) box.scrollTop += box.scrollHeight - height
    })
    return ok
  }
  const flash = (el: Element) => {
    follow.current = false
    el.scrollIntoView({ block: "center", behavior: "smooth" })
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
  const hist = useRef(history)
  hist.current = history
  const live = useRef(id)
  live.current = id
  useEffect(
    () => () => {
      live.current = ""
    },
    [],
  )
  const reveal = async (ref: string) => {
    const seq = Number(ref.split(".")[0])
    const mine = id
    for (let pages = 0; live.current === mine; pages++) {
      const now = hist.current
      const root = now.turns.find((x) => x.seq === seq)?.thread
      if (root) {
        setThread(root)
        setTarget({ ref })
        side("threads")
        return
      }
      const el = find(ref)
      if (el) return flash(el)
      if (!now.more || seq >= (now.oldest ?? 0) || pages >= 60) break
      follow.current = false
      const before = now.oldest
      if (!(await older())) break
      await new Promise((done) => requestAnimationFrame(done))
      if (hist.current.oldest === before) break
    }
    if (live.current === mine) toast(t("bots.quoteMissing"))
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
    openSent: (h) => openSent(model, h),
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
  const mention = (member: GroupMember) => {
    const key = groupDraftKey(id)
    const now = getDraft(key)
    setDraft(key, `${now && !/\s$/.test(now) ? `${now} ` : now}@${member.handle} `)
    if (sheetSide) setSheet(false)
    requestAnimationFrame(() => field.current?.focus())
  }
  const edit = () => group && dialog.set(<GroupDialog model={model} group={group} saved={read.reload} />)
  const reload = () => {
    follow.current = true
    read.reload()
  }
  const sideProps = group && {
    model,
    group,
    turn: shown,
    tab,
    setTab: (next: SideTab) => {
      setTab(next)
      setMarked([])
      if (next !== "threads") setThread(null)
    },
    thread: openThread,
    setThread: (root: string | null) => {
      setThread(root)
      setTab(root ? "threads" : "members")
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
            if (near || el.scrollTop < top.current) follow.current = near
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
            {history.more && !gone && (
              <Button variant="link" className="mx-auto block" onClick={() => void older()}>
                {t("transcript.older")}
              </Button>
            )}
            {!gone && (
              <GroupStream
                turns={main}
                task={task}
                locale={locale}
                act={act}
                counts={{ quoted: quotedIndex(main), threads: threadCounts }}
                members={group?.members}
              />
            )}
          </div>
        </div>
        {thread && (
          <div className="mx-auto flex w-full max-w-3xl flex-col px-2 pb-1">
            {away && <JumpToLatest label={t("chatbar.latest")} onClick={toLatest} />}
            <ActivityStrip model={model} id={id} turn={turnIn(shown)} task={task} reload={read.reload} />
            <GroupComposer
              model={model}
              thread={thread}
              disabled={stale}
              confirm={() => requestRemembered<GroupThread>(model, "bots.groupRead", { id })}
              reload={reload}
              reply={reply}
              clearReply={() => setReply(null)}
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
