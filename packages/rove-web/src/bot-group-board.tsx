import {
  BOARD_ITEMS,
  type BoardItem,
  type BoardKind,
  type GroupBoard,
  type GroupHandoff,
} from "@sma1lboy/rove-core/bots/group.ts"
import {
  IconArrowBackUp,
  IconArrowForwardUp,
  IconCheck,
  IconFlag,
  IconLink,
  IconPlus,
  IconPointFilled,
  IconTrash,
} from "@tabler/icons-react"
import { type FormEvent, useEffect, useRef, useState } from "react"
import { SentLinks } from "./bot-group-handoff.tsx"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import type { Remembered } from "./remembered.ts"
import { toast } from "./ui.ts"
import { BOT_SECTION as SECTION, BOT_HEAD as SECTION_HEAD } from "./ui/bot.ts"
import { Button } from "./ui/button.tsx"
import { Chevron } from "./ui/chevron.tsx"
import { EASE_COLORS, Fold } from "./ui/motion.tsx"
import { Segmented } from "./ui/segmented.tsx"
import { SectionPending } from "./ui/stale.tsx"
import { INPUT } from "./ui/text.ts"
import { clock } from "./when.ts"

export const boardFailed = (err: unknown) =>
  err instanceof Error && /Board full/.test(err.message)
    ? t("bots.boardFull", { max: BOARD_ITEMS })
    : t("bots.boardError")

const KINDS: readonly BoardKind[] = ["todo", "decision", "point", "link"]
const LEAD = { decision: IconFlag, point: IconPointFilled, link: IconLink } as const
const KIND_LABEL = {
  point: "bots.boardPoint",
  todo: "bots.boardTodo",
  decision: "bots.boardDecision",
  link: "bots.boardLink",
} as const

function Item(props: {
  item: BoardItem
  locale: string
  marked: boolean
  run: (op: string, args: Record<string, unknown>) => void
  reveal: (ref: string) => void
  sent: readonly GroupHandoff[]
  allSent?: readonly GroupHandoff[]
  hand?: (item: BoardItem) => void
  openSent?: (h: GroupHandoff) => void
  sentNames?: ReadonlyMap<string, string>
}) {
  const { item } = props
  const by = item.by.kind === "owner" ? t("bots.you") : item.by.member.name
  const done = !!item.done
  const Lead = item.kind === "todo" ? IconCheck : LEAD[item.kind]
  return (
    <li
      className="group/item relative -mx-2 flex min-w-0 gap-2 rounded-md px-2 py-1.5 transition-colors duration-120 hover:bg-accent/50 motion-safe:animate-fade-in data-flash:bg-primary-soft"
      data-board-item={item.id}
      data-flash={props.marked ? "" : undefined}
      data-board-kind={item.kind}
    >
      {item.kind === "todo" ? (
        <label className="mt-0.5 flex-none cursor-pointer">
          <input
            type="checkbox"
            className="peer sr-only"
            checked={done}
            aria-label={item.text}
            onChange={() => props.run("bots.boardDone", { item: item.id, done: !done })}
          />
          <span
            aria-hidden="true"
            className={`grid size-4 place-items-center rounded-sm border-hairline transition-colors peer-focus-visible:outline-1 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring ${done ? "border-primary bg-primary text-primary-foreground" : "border-border-strong bg-card text-transparent"}`}
          >
            <IconCheck className="size-3" stroke={3} aria-hidden="true" />
          </span>
        </label>
      ) : (
        <span className="mt-0.5 grid size-4 flex-none place-items-center" title={t(KIND_LABEL[item.kind])}>
          <Lead
            className={`size-3.5 ${item.kind === "decision" ? "text-primary" : "text-subtle-foreground"}`}
            aria-label={t(KIND_LABEL[item.kind])}
          />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className={`m-0 break-words text-body ${done ? "text-muted-foreground line-through" : "text-foreground"}`}>
          {item.url ? (
            <a href={item.url} target="_blank" rel="noreferrer noopener" className="text-primary hover:underline">
              {item.text}
            </a>
          ) : (
            item.text
          )}
        </p>
        <p className="m-0 font-sans text-meta text-subtle-foreground">
          {by} · {clock(item.at)}
        </p>
        {props.sent.length > 0 && props.openSent && (
          <p className="m-0 flex flex-wrap gap-x-3 font-sans text-meta">
            <SentLinks sent={props.sent} all={props.allSent} names={props.sentNames} open={props.openSent} />
          </p>
        )}
      </div>
      <span className="absolute top-1 right-1 flex items-start gap-0.5 rounded-md bg-popover opacity-0 transition-opacity group-hover/item:opacity-100 group-focus-within/item:opacity-100 touch:static touch:flex-none touch:bg-transparent touch:opacity-100">
        {item.from && (
          <Button
            variant="icon"
            aria-label={t("bots.boardSource")}
            title={t("bots.boardSource")}
            data-board-source={item.from}
            onClick={() => props.reveal(item.from ?? "")}
          >
            <IconArrowBackUp className="size-4" aria-hidden="true" />
          </Button>
        )}
        {props.hand && !done && (
          <Button
            variant="icon"
            aria-label={t("bots.hand")}
            title={t("bots.hand")}
            data-board-hand={item.id}
            onClick={() => props.hand?.(item)}
          >
            <IconArrowForwardUp className="size-4" aria-hidden="true" />
          </Button>
        )}
        <Button
          variant="icon"
          aria-label={t("bots.boardRemove")}
          title={t("bots.boardRemove")}
          onClick={() => props.run("bots.boardRemove", { item: item.id })}
        >
          <IconTrash className="size-4" aria-hidden="true" />
        </Button>
      </span>
    </li>
  )
}

export function BoardPane(props: {
  model: AppModel
  id: string
  read: Remembered<GroupBoard>
  locale: string
  reveal: (ref: string) => void
  marked: readonly string[]
  hand?: (item: BoardItem) => void
  openSent?: (h: GroupHandoff) => void
  sentNames?: ReadonlyMap<string, string>
}) {
  const { model, id, read } = props
  const [adding, setAdding] = useState(false)
  const [more, setMore] = useState<boolean | null>(null)
  const [kind, setKind] = useState<BoardKind>("point")
  const [text, setText] = useState("")
  const [url, setUrl] = useState("")
  const box = useRef<HTMLElement>(null)
  const first = props.marked[0]
  const loaded = !!read.value
  useEffect(() => {
    if (first && loaded)
      box.current?.querySelector(`[data-board-item="${CSS.escape(first)}"]`)?.scrollIntoView({ block: "center" })
  }, [first, loaded])
  const run = (op: string, args: Record<string, unknown>) =>
    void model.client
      .request(op, { id, ...args })
      .catch(() => toast(t("bots.boardError"), "error"))
      .finally(read.reload)
  const add = (e: FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return
    if (kind === "link" && !/^https:\/\/\S+$/.test(url.trim())) return toast(t("bots.boardBadLink"), "error")
    void model.client
      .request<{ same?: boolean }>("bots.boardAdd", {
        id,
        kind,
        text: text.trim(),
        ...(kind === "link" && { url: url.trim() }),
      })
      .then((res) => {
        if (res.same) toast(t("bots.boardSame"))
        setText("")
        setUrl("")
        setAdding(false)
      })
      .catch((err: unknown) => toast(boardFailed(err), "error"))
      .finally(read.reload)
  }
  const items = [...(read.value?.items ?? [])].reverse()
  const open = KINDS.flatMap((k) => items.filter((item) => !item.done && item.kind === k))
  const done = items.filter((item) => item.done)
  const showDone = more ?? done.some((item) => props.marked.includes(item.id))
  const row = (item: BoardItem) => (
    <Item
      key={item.id}
      item={item}
      locale={props.locale}
      marked={props.marked.includes(item.id)}
      run={run}
      reveal={props.reveal}
      sent={(read.value?.sent ?? []).filter((h) => h.item === item.id)}
      allSent={read.value?.sent}
      hand={props.hand}
      openSent={props.openSent}
      sentNames={props.sentNames}
    />
  )
  return (
    <section ref={box} className={SECTION} data-group-board="">
      <h3 className={SECTION_HEAD}>
        {t("bots.sideBoard")}
        {items.length > 0 && <span className="font-normal tabular-nums">{items.length}</span>}
        <Button
          variant="icon"
          className="-my-1 ml-auto"
          aria-label={t("bots.boardNew")}
          title={t("bots.boardNew")}
          aria-expanded={adding}
          data-board-new=""
          onClick={() => setAdding(!adding)}
        >
          <IconPlus
            className={`size-4 transition-transform duration-180 ${adding ? "rotate-45" : ""}`}
            aria-hidden="true"
          />
        </Button>
      </h3>
      {adding && (
        <form className="flex flex-col gap-2 pb-2 motion-safe:animate-fade-in" onSubmit={add}>
          <Segmented
            label={t("bots.sideBoard")}
            value={kind}
            picks={KINDS.map((k) => ({ value: k, label: t(KIND_LABEL[k]) }))}
            onPick={setKind}
          />
          <input
            className={INPUT}
            value={text}
            maxLength={280}
            // biome-ignore lint/a11y/noAutofocus: the field appears because the person pressed Add
            autoFocus
            placeholder={t("bots.boardText")}
            aria-label={t("bots.boardText")}
            onChange={(e) => setText(e.currentTarget.value)}
          />
          {kind === "link" && (
            <input
              className={INPUT}
              value={url}
              type="url"
              maxLength={500}
              placeholder={t("bots.boardUrl")}
              aria-label={t("bots.boardLink")}
              onChange={(e) => setUrl(e.currentTarget.value)}
            />
          )}
          <div className="flex gap-2">
            <Button type="submit" size="sm" tone="primary" disabled={!text.trim()}>
              {t("bots.boardAdd")}
            </Button>
            <Button size="sm" onClick={() => setAdding(false)}>
              {t("bots.boardCancel")}
            </Button>
          </div>
        </form>
      )}
      {!read.value ? (
        <SectionPending {...read} onRetry={read.reload} rows={2} />
      ) : (
        <>
          {items.length === 0 && !adding && (
            <p className="m-0 font-sans text-meta text-muted-foreground">{t("bots.boardEmpty")}</p>
          )}
          <ul className="m-0 flex list-none flex-col p-0">{open.map(row)}</ul>
          {done.length > 0 && (
            <div data-board-section="done">
              <Button
                variant="row"
                aria-expanded={showDone}
                onClick={() => setMore(!showDone)}
                className={`flex items-center gap-1 py-1 font-sans text-meta text-subtle-foreground hover:text-foreground ${EASE_COLORS}`}
              >
                <Chevron right={!showDone} />
                {t("bots.boardFinished", { count: done.length })}
              </Button>
              <Fold open={showDone}>
                <ul className="m-0 flex list-none flex-col p-0">{done.map(row)}</ul>
              </Fold>
            </div>
          )}
        </>
      )}
    </section>
  )
}
