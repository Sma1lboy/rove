import {
  BOARD_ITEMS,
  type BoardItem,
  type BoardKind,
  type GroupBoard,
  type GroupHandoff,
} from "@sma1lboy/rove-core/bots/group.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Checkbox } from "@sma1lboy/rove-ui/check-row.tsx"
import { Chevron } from "@sma1lboy/rove-ui/chevron.tsx"
import { INPUT } from "@sma1lboy/rove-ui/dialog-recipes.ts"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { Fold } from "@sma1lboy/rove-ui/motion.tsx"
import { EASE_COLORS } from "@sma1lboy/rove-ui/recipes.ts"
import { SECTION, SECTION_HEAD } from "@sma1lboy/rove-ui/section.tsx"
import { Segmented } from "@sma1lboy/rove-ui/segmented.tsx"
import { type FormEvent, useEffect, useRef, useState } from "react"
import { t } from "../i18n/index.ts"
import { type Remembered, ahead } from "../lib/remembered.ts"
import { clock } from "../lib/when.ts"
import type { AppModel } from "../model.ts"
import { dropDraft, useFormDraft } from "../terminal/composer/form-draft.ts"
import { toast } from "../ui.ts"
import { SectionPending } from "../ui/controls/stale.tsx"
import { SentLinks } from "./bot-group-handoff.tsx"

export type ShownItem = BoardItem & { readonly pending?: true }
export type ShownBoard = Omit<GroupBoard, "items"> & { readonly items: readonly ShownItem[] }

export const boardFailed = (err: unknown) =>
  err instanceof Error && /Board full/.test(err.message)
    ? t("bots.boardFull", { max: BOARD_ITEMS })
    : t("bots.boardError")

let pendingSeq = 0

export interface BoardAdd {
  readonly kind: BoardKind
  readonly text: string
  readonly url?: string
  readonly from?: string
}

export function addBoardItem(model: AppModel, id: string, args: BoardAdd): Promise<{ readonly same?: boolean }> {
  const item: ShownItem = {
    id: `pending:${++pendingSeq}`,
    kind: args.kind,
    text: args.text,
    ...(args.url === undefined ? {} : { url: args.url }),
    by: { kind: "owner" },
    at: Date.now(),
    pending: true,
  }
  return ahead(
    model,
    "bots.boardRead",
    { id },
    (now: ShownBoard) => ({ ...now, items: [...now.items, item] }),
    () => model.client.request<{ readonly same?: boolean }>("bots.boardAdd", { id, ...args }),
  )
}

export function boardRun(model: AppModel, id: string, op: string, args: Record<string, unknown>): void {
  const at = Date.now()
  const change = (now: ShownBoard): ShownBoard => {
    if (op === "bots.boardDone")
      return {
        ...now,
        items: now.items.map((item) => {
          if (item.id !== args.item) return item
          const { done: _, ...rest } = item
          return args.done ? { ...rest, done: { by: { kind: "owner" as const }, at } } : rest
        }),
      }
    if (op === "bots.boardRemove") return { ...now, items: now.items.filter((item) => item.id !== args.item) }
    return now
  }
  void ahead(model, "bots.boardRead", { id }, change, () => model.client.request(op, { id, ...args })).catch(() =>
    toast(t("bots.boardError"), "error"),
  )
}

const KINDS: readonly BoardKind[] = ["todo", "decision", "point", "link"]
const LEAD = { decision: "flag", point: "point-filled", link: "link" } as const
const KIND_LABEL = {
  point: "bots.boardPoint",
  todo: "bots.boardTodo",
  decision: "bots.boardDecision",
  link: "bots.boardLink",
} as const

function Item(props: {
  item: ShownItem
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
  const pending = !!item.pending
  const lead = item.kind === "todo" ? "check" : LEAD[item.kind]
  return (
    <li
      className={`group/item relative -mx-2 flex min-w-0 gap-2 rounded-item px-2 py-2 transition-colors duration-120 hover:bg-accent/50 data-flash:bg-primary-soft ${pending ? "opacity-60" : "motion-safe:animate-fade-in"}`}
      data-board-item={item.id}
      data-flash={props.marked ? "" : undefined}
      data-board-kind={item.kind}
    >
      {item.kind === "todo" ? (
        // biome-ignore lint/a11y/noLabelWithoutControl: Checkbox is the control
        <label className={pending ? "mt-0.5 flex-none cursor-default" : "mt-0.5 flex-none cursor-pointer"}>
          <Checkbox
            checked={done}
            disabled={pending}
            aria-label={item.text}
            onChange={() => {
              // act-ok: 1 看板勾选立刻变，失败恢复
              if (!pending) props.run("bots.boardDone", { item: item.id, done: !done })
            }}
          />
        </label>
      ) : (
        <span
          className="mt-0.5 grid size-4 flex-none place-items-center"
          title={t(KIND_LABEL[item.kind])}
          role="img"
          aria-label={t(KIND_LABEL[item.kind])}
        >
          <Icon name={lead} className={item.kind === "decision" ? "text-primary" : "text-subtle-foreground"} />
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
      {pending && (
        <span className="mt-0.5 flex-none text-subtle-foreground">
          <Dots />
        </span>
      )}
      {!pending && (
        <span className="absolute top-1 right-1 flex items-start gap-0.5 rounded-icon bg-popover opacity-0 transition-opacity group-hover/item:opacity-100 group-focus/item:opacity-100 group-has-focus/item:opacity-100 touch:static touch:flex-none touch:bg-transparent touch:opacity-100">
          {item.from && (
            <Button
              variant="icon"
              aria-label={t("bots.boardSource")}
              title={t("bots.boardSource")}
              data-board-source={item.from}
              onClick={() => props.reveal(item.from ?? "")}
            >
              <Icon name="reply" size="md" />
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
              <Icon name="forward" size="md" />
            </Button>
          )}
          <Button
            variant="icon"
            // act-ok: 1 按钮文案键，不是请求
            aria-label={t("bots.boardRemove")}
            // act-ok: 1 按钮文案键，不是请求
            title={t("bots.boardRemove")}
            onClick={() => {
              // act-ok: 1 看板移除立刻变，失败恢复
              props.run("bots.boardRemove", { item: item.id })
            }}
          >
            <Icon name="delete" size="md" />
          </Button>
        </span>
      )}
    </li>
  )
}

export function BoardPane(props: {
  model: AppModel
  id: string
  read: Remembered<ShownBoard>
  locale: string
  reveal: (ref: string) => void
  marked: readonly string[]
  hand?: (item: BoardItem) => void
  openSent?: (h: GroupHandoff) => void
  sentNames?: ReadonlyMap<string, string>
}) {
  const { model, id, read } = props
  const [more, setMore] = useState<boolean | null>(null)
  const formKey = `form/board/${id}`
  const { now, patch, clear, touched } = useFormDraft(formKey, { kind: "point" as BoardKind, text: "", url: "" })
  const { kind, text, url } = now
  const [adding, setAdding] = useState(touched)
  const box = useRef<HTMLElement>(null)
  const first = props.marked[0]
  const loaded = !!read.value
  useEffect(() => {
    if (first && loaded)
      box.current?.querySelector(`[data-board-item="${CSS.escape(first)}"]`)?.scrollIntoView({ block: "center" })
  }, [first, loaded])
  const run = (op: string, args: Record<string, unknown>) => boardRun(model, id, op, args)
  const add = (e: FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return
    if (kind === "link" && !/^https:\/\/\S+$/.test(url.trim())) return toast(t("bots.boardBadLink"), "error")
    const args = { kind, text: text.trim(), ...(kind === "link" ? { url: url.trim() } : {}) }
    clear()
    void addBoardItem(model, id, args)
      .then((res) => {
        if (res.same) toast(t("bots.boardSame"))
        setAdding(false)
      })
      .catch((err: unknown) => {
        patch({ kind, text, url })
        toast(boardFailed(err), "error")
      })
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
          <Icon name="add" size="md" className={`transition-transform duration-180 ${adding ? "rotate-45" : ""}`} />
        </Button>
      </h3>
      {adding && (
        <form className="flex flex-col gap-2 pb-2 motion-safe:animate-fade-in" onSubmit={add}>
          <Segmented
            label={t("bots.sideBoard")}
            value={kind}
            picks={KINDS.map((k) => ({ value: k, label: t(KIND_LABEL[k]) }))}
            onPick={(next) => patch({ kind: next })}
          />
          <input
            className={INPUT}
            value={text}
            maxLength={280}
            // biome-ignore lint/a11y/noAutofocus: the field appears because the person pressed Add
            autoFocus
            placeholder={t("bots.boardText")}
            aria-label={t("bots.boardText")}
            onChange={(e) => patch({ text: e.currentTarget.value })}
          />
          {kind === "link" && (
            <input
              className={INPUT}
              value={url}
              type="url"
              maxLength={500}
              placeholder={t("bots.boardUrl")}
              aria-label={t("bots.boardLink")}
              onChange={(e) => patch({ url: e.currentTarget.value })}
            />
          )}
          <div className="flex gap-2">
            <Button type="submit" size="sm" tone="primary" disabled={!text.trim()}>
              {/* act-ok: 1 按钮文案键，不是请求 */}
              {t("bots.boardAdd")}
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setAdding(false)
                dropDraft(formKey, () => setAdding(true))
              }}
            >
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
