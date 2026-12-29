import type { BoardKind, GroupTurn } from "@sma1lboy/rove-core/bots/group.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { CheckRow } from "@sma1lboy/rove-ui/check-row.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { useRef, useState } from "react"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { createStore, useStore } from "../store.ts"
import { toast } from "../ui.ts"
import { HINT } from "../ui/controls/text.ts"
import type { GroupMsg } from "./bot-group-messages.ts"

export type OfferState = "taking" | "declining" | "gone"
export const offers = createStore<Readonly<Record<string, OfferState>>>({})

export const setOffer = (ref: string, state: OfferState | null): void => {
  const cur = offers.get()
  if (state === null) {
    if (!(ref in cur)) return
    const { [ref]: _, ...rest } = cur
    offers.set(rest)
  } else if (cur[ref] !== state) {
    offers.set({ ...cur, [ref]: state })
  }
}

export function takeOffer(
  model: AppModel,
  id: string,
  m: { readonly ref: string; readonly seq: number },
  picks: readonly number[] | null,
  after: {
    readonly reloadRead: () => void
    readonly reloadBoard: () => void
    readonly reloadHistoryAt: (seq: number) => Promise<unknown>
  },
): void {
  const ref = m.ref
  if (offers.get()[ref] === "taking") return
  setOffer(ref, picks ? "taking" : "declining")
  void model.client
    // act-ok: 3 提议卡等回话时按钮三个点
    .request<Partial<Taken>>(picks ? "bots.offerTake" : "bots.offerDecline", {
      id,
      ref,
      ...(picks && { picks }),
    })
    .then((took) => {
      if (picks) {
        setOffer(ref, "gone")
        tookToast(took)
      }
    })
    .catch(() => {
      setOffer(ref, null)
      toast(t("bots.offerBusy"), "error")
    })
    .finally(() => {
      after.reloadRead()
      after.reloadBoard()
      void after.reloadHistoryAt(m.seq + 1).catch(() => {})
    })
}

const LEAD = { decision: "flag", point: "point-filled", link: "link" } as const
const KIND = {
  point: "bots.boardPoint",
  todo: "bots.boardTodo",
  decision: "bots.boardDecision",
  link: "bots.boardLink",
} as const satisfies Record<BoardKind, string>

export function OfferCard(props: {
  m: GroupMsg
  room?: number
  take: (picks: readonly number[] | null) => void
  focus?: (scope: Element | null) => void
}) {
  const offer = props.m.offer
  const card = useRef<HTMLDivElement>(null)
  const [off, setOff] = useState<ReadonlySet<number>>(new Set())
  const state = useStore(offers)[props.m.ref]
  if (!offer) return null
  if (state === "gone") return null
  if (offer.closed || state === "declining")
    return (
      <p className={`m-0 mt-1 ${HINT}`} data-msg-offer="declined">
        {t("bots.offerDeclined")}
      </p>
    )
  const taking = state === "taking"
  const picks = offer.items.flatMap((_, i) => (off.has(i) ? [] : [i]))
  return (
    <div
      ref={card}
      className="mt-2 flex max-w-lg flex-col gap-1 rounded-panel outline-hairline outline-border bg-panel p-3 motion-safe:animate-fade-in"
      data-msg-offer={props.m.ref}
    >
      <p className={`m-0 ${HINT}`}>
        {t(offer.full ? "bots.offerFull" : "bots.offerTitle", { name: props.m.who?.name ?? "" })}
      </p>
      {offer.items.map((item, i) => {
        const lead = item.kind === "todo" ? null : LEAD[item.kind]
        return (
          <CheckRow
            key={`${item.kind}:${item.text}`}
            icon={lead && <Icon name={lead} className="text-subtle-foreground" />}
            name={item.text}
            subtitle={t(KIND[item.kind])}
            checked={!off.has(i)}
            disabled={taking}
            onToggle={() => {
              if (!taking) setOff(new Set(off.has(i) ? [...off].filter((n) => n !== i) : [...off, i]))
            }}
          />
        )
      })}
      {props.room !== undefined && props.room < picks.length && !(offer.full && !props.room) && (
        <p className={`m-0 ${HINT} text-warning`} data-offer-room={props.room}>
          {t(props.room ? "bots.offerRoom" : "bots.offerNoRoom", { count: props.room })}
        </p>
      )}
      <div className="flex gap-2 pt-1">
        <Button
          size="sm"
          tone="primary"
          busy={taking}
          disabled={!picks.length}
          data-offer-add=""
          onClick={() => {
            props.take(picks)
            props.focus?.(card.current)
          }}
        >
          {t("bots.offerAdd", { count: picks.length })}
        </Button>
        <Button
          size="sm"
          aria-disabled={taking || undefined}
          data-offer-skip=""
          onClick={() => {
            if (!taking) {
              props.take(null)
              props.focus?.(card.current)
            }
          }}
        >
          {t("bots.offerSkip")}
        </Button>
      </div>
    </div>
  )
}

export function TookNote({ turn, view }: { turn: GroupTurn; view?: (ids: readonly string[]) => void }) {
  const took = turn.took
  if (!took) return null
  const board = took.board ?? []
  return (
    <p
      className={`m-0 mt-1 ml-12.5 flex flex-wrap items-center gap-x-2 ${HINT} motion-safe:animate-fade-in`}
      data-group-took={took.state}
    >
      {took.state === "added"
        ? [
            board.length || !took.left
              ? t("bots.tookAdded", { name: took.member?.name ?? "", count: board.length })
              : "",
            took.left ? t("bots.tookLeft", { count: took.left }) : "",
          ]
            .filter(Boolean)
            .join(" ")
        : t(took.state === "declined" ? "bots.tookDeclined" : "bots.tookUnclear")}
      {took.state === "added" && board.length > 0 && view && (
        <Button variant="link" onClick={() => view(board)}>
          {t("bots.tookView")}
        </Button>
      )}
    </p>
  )
}

export interface Taken {
  readonly added: readonly string[]
  readonly same: readonly string[]
  readonly left: number
}

export function tookToast({ added = [], same = [], left = 0 }: Partial<Taken>): void {
  if (!left) return
  const said = [
    added.length ? t("bots.offerAdded", { count: added.length }) : "",
    same.length ? t("bots.offerSame", { count: same.length }) : "",
    left ? t("bots.offerLeft", { count: left }) : "",
  ]
  toast(said.filter(Boolean).join(" · "), "error")
}
