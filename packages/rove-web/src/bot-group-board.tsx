import type { BoardItem, BoardKind, GroupBoard } from "@sma1lboy/rove-core/bots/group-board.ts"
import { IconArrowBackUp, IconCheck, IconTrash } from "@tabler/icons-react"
import { type FormEvent, useState } from "react"
import { clock } from "./bot-group-messages.ts"
import { t } from "./i18n/index.ts"
import type { AppModel } from "./model.ts"
import type { Remembered } from "./remembered.ts"
import { toast } from "./ui.ts"
import { Button } from "./ui/button.tsx"
import { Segmented } from "./ui/segmented.tsx"
import { SectionPending } from "./ui/stale.tsx"
import { INPUT } from "./ui/text.ts"

const KINDS: readonly BoardKind[] = ["point", "todo", "decision", "link"]
const KIND_LABEL = {
  point: "bots.boardPoint",
  todo: "bots.boardTodo",
  decision: "bots.boardDecision",
  link: "bots.boardLink",
} as const

function Item(props: {
  item: BoardItem
  locale: string
  run: (op: string, args: Record<string, unknown>) => void
  reveal: (ref: string) => void
}) {
  const { item } = props
  const by = item.by.kind === "owner" ? t("bots.you") : item.by.member.name
  const done = !!item.done
  return (
    <li
      className="group/item flex min-w-0 gap-2 rounded-md px-2 py-1.5 hover:bg-accent/50 motion-safe:animate-fade-in"
      data-board-item={item.id}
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
        <span className="mt-0.5 flex-none font-mono text-meta text-subtle-foreground">{t(KIND_LABEL[item.kind])}</span>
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
          {by} · {clock(item.at, props.locale)}
        </p>
      </div>
      <span className="flex flex-none items-start gap-0.5 opacity-0 transition-opacity group-hover/item:opacity-100 group-focus-within/item:opacity-100 touch:opacity-100">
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
}) {
  const { model, id, read } = props
  const [kind, setKind] = useState<BoardKind>("point")
  const [text, setText] = useState("")
  const [url, setUrl] = useState("")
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
      .request("bots.boardAdd", { id, kind, text: text.trim(), ...(kind === "link" && { url: url.trim() }) })
      .then(() => {
        setText("")
        setUrl("")
      })
      .catch(() => toast(t("bots.boardError"), "error"))
      .finally(read.reload)
  }
  if (!read.value) return <SectionPending {...read} onRetry={read.reload} rows={3} />
  const items = [...read.value.items].reverse()
  return (
    <div className="flex min-h-0 flex-col gap-3" data-group-board="">
      <form className="flex flex-col gap-2 px-2" onSubmit={add}>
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
        <Button type="submit" disabled={!text.trim()} className="self-start">
          {t("bots.boardAdd")}
        </Button>
      </form>
      {items.length === 0 ? (
        <p className="m-0 px-2 text-meta text-muted-foreground">{t("bots.boardEmpty")}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col p-0">
          {items.map((item) => (
            <Item key={item.id} item={item} locale={props.locale} run={run} reveal={props.reveal} />
          ))}
        </ul>
      )}
    </div>
  )
}
