import { BOARD_ITEMS, type GroupBoard, type GroupMember, type GroupThread } from "@sma1lboy/rove-core/bots/group.ts"
import { focusAfterPress } from "@sma1lboy/rove-ui/lib/focus-after-press.ts"
import type { RefObject } from "react"
import { t } from "../i18n/index.ts"
import { isTouch } from "../keys/key-hints.ts"
import type { AppModel } from "../model.ts"
import { getDraft, setDraft } from "../terminal/composer/term-drafts.ts"
import { dialog, toast } from "../ui.ts"
import { stopMember } from "./bot-group-activity.tsx"
import { addBoardItem, boardFailed } from "./bot-group-board.tsx"
import { groupDraftKey } from "./bot-group-composer.tsx"
import { GroupDialog } from "./bot-group-dialog.tsx"
import { followUpDialog } from "./bot-group-followup.tsx"
import { type HandSource, handOffDialog } from "./bot-group-handoff.tsx"
import type { GroupMsg } from "./bot-group-messages.ts"
import { takeOffer } from "./bot-group-offer.tsx"
import type { SideTab } from "./bot-group-side.tsx"
import type { StreamActions } from "./bot-group-stream.tsx"
import { openOwnerLook } from "./bot-owner.tsx"

export function useGroupActions(args: {
  model: AppModel
  id: string
  group: GroupThread["group"] | undefined
  board: GroupBoard | undefined
  names: ReadonlyMap<string, string>
  locale: string
  sheetSide: boolean
  field: RefObject<HTMLTextAreaElement | null>
  setTab: (tab: SideTab) => void
  setThread: (root: string | null) => void
  setSheet: (open: boolean) => void
  setReply: (msg: GroupMsg | null) => void
  setMarked: (ids: readonly string[]) => void
  side: (next?: SideTab) => void
  reveal: (ref: string) => Promise<void>
  reloadRead: () => void
  reloadBoard: () => void
  reloadHistoryAt: (seq: number) => Promise<unknown>
}) {
  const {
    model,
    id,
    group,
    board,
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
    reloadRead,
    reloadBoard,
    reloadHistoryAt,
  } = args

  const hand = (source: HandSource) => {
    if (source.item) setTab("board")
    if (group) dialog.set(handOffDialog({ model, id, source, members: group.members, done: reloadBoard }))
  }

  const act: StreamActions = {
    model,
    offer: (m, picks) => takeOffer(model, id, m, picks, { reloadRead, reloadBoard, reloadHistoryAt }),
    hand: (m) => hand({ from: m.ref, text: m.text }),
    handItem: (item) => hand({ item: item.id, text: [item.text, item.url].filter(Boolean).join("\n") }),
    room: board && Math.max(0, BOARD_ITEMS - board.items.length),
    sent: board?.sent,
    sentNames: names,
    openSent: (h) => group && dialog.set(followUpDialog({ model, group, h, all: board?.sent ?? [], names, locale })),
    reply: (m) => {
      setReply(m)
      field.current?.focus()
    },
    thread: (m) => {
      setThread(m.ref)
      side("threads")
    },
    board: (m) =>
      void addBoardItem(model, id, {
        kind: "point",
        text: m.text.replace(/\s+/g, " ").trim().slice(0, 280),
        from: m.ref,
      })
        .then((res) => toast(t(res.same ? "bots.boardSame" : "bots.addedToBoard")))
        .catch((err: unknown) => toast(boardFailed(err), "error")),
    reveal: (ref) => void reveal(ref),
    stop: (m) => m.who && stopMember(model, id, m.seq, m.who, reloadRead),
    answer: (m, key) =>
      m.who &&
      m.ask &&
      model.client
        /* act-ok: 1 chosen answer stays picked */
        .request("bots.groupAnswer", { id, seq: m.seq, member: m.who.taskId, askId: m.ask.id, key })
        .catch((err) => {
          toast(t("bots.answerGone"), "error")
          throw err
        })
        .finally(reloadRead),
    me: () => openOwnerLook(model),
    focus: (scope) => focusAfterPress(field.current, scope, isTouch()),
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

  const edit = () => group && dialog.set(<GroupDialog model={model} group={group} saved={reloadRead} />)

  return { act, mention, edit }
}
