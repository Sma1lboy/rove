import type { BoardKind, GroupTurn } from "@sma1lboy/rove-core/bots/group.ts"
import { IconFlag, IconLink, IconPointFilled } from "@tabler/icons-react"
import { useState } from "react"
import type { GroupMsg } from "./bot-group-messages.ts"
import { t } from "./i18n/index.ts"
import { toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { CheckRow } from "./ui/check-row.tsx"
import { HINT } from "./ui/text.ts"

const LEAD = { decision: IconFlag, point: IconPointFilled, link: IconLink } as const
const KIND = {
  point: "bots.boardPoint",
  todo: "bots.boardTodo",
  decision: "bots.boardDecision",
  link: "bots.boardLink",
} as const satisfies Record<BoardKind, string>

export function OfferCard(props: { m: GroupMsg; room?: number; take: (picks: readonly number[] | null) => void }) {
  const offer = props.m.offer
  const [off, setOff] = useState<ReadonlySet<number>>(new Set())
  if (!offer) return null
  if (offer.closed)
    return (
      <p className={`m-0 mt-1 ${HINT}`} data-msg-offer="declined">
        {t("bots.offerDeclined")}
      </p>
    )
  const picks = offer.items.flatMap((_, i) => (off.has(i) ? [] : [i]))
  return (
    <div
      className="mt-1.5 flex max-w-lg flex-col gap-1 rounded-md border-hairline border-border bg-card p-2 motion-safe:animate-fade-in"
      data-msg-offer={props.m.ref}
    >
      <p className={`m-0 ${HINT}`}>
        {t(offer.full ? "bots.offerFull" : "bots.offerTitle", { name: props.m.who?.name ?? "" })}
      </p>
      {offer.items.map((item, i) => {
        const Lead = item.kind === "todo" ? null : LEAD[item.kind]
        return (
          <CheckRow
            key={`${item.kind}:${item.text}`}
            icon={Lead && <Lead className="size-3.5 flex-none text-subtle-foreground" aria-hidden="true" />}
            name={item.text}
            subtitle={t(KIND[item.kind])}
            checked={!off.has(i)}
            onToggle={() => setOff(new Set(off.has(i) ? [...off].filter((n) => n !== i) : [...off, i]))}
          />
        )
      })}
      {props.room !== undefined && props.room < picks.length && !(offer.full && !props.room) && (
        <p className={`m-0 ${HINT} text-warning`} data-offer-room={props.room}>
          {t(props.room ? "bots.offerRoom" : "bots.offerNoRoom", { count: props.room })}
        </p>
      )}
      <div className="flex gap-2 pt-1">
        <Button size="sm" tone="primary" disabled={!picks.length} data-offer-add="" onClick={() => props.take(picks)}>
          {t("bots.offerAdd", { count: picks.length })}
        </Button>
        <Button size="sm" data-offer-skip="" onClick={() => props.take(null)}>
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
  const said = [
    added.length || (!same.length && !left) ? t("bots.offerAdded", { count: added.length }) : "",
    same.length ? t("bots.offerSame", { count: same.length }) : "",
    left ? t("bots.offerLeft", { count: left }) : "",
  ]
  toast(said.filter(Boolean).join(" · "), left ? "error" : undefined)
}
