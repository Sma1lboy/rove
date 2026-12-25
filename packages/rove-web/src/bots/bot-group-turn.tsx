import {
  type BoardItem,
  type GroupFile,
  type GroupHandoff,
  type GroupMember,
  type GroupTurn,
  memberLabel,
} from "@sma1lboy/rove-core/bots/group.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { EASE_COLORS } from "@sma1lboy/rove-ui/recipes.ts"
import type { MouseEvent, ReactNode } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "../bot-avatar.tsx"
import { t } from "../i18n/index.ts"
import { clock } from "../lib/when.ts"
import type { AppModel } from "../model.ts"
import { MarkdownView } from "../transcript/markdown-view.tsx"
import { ScreenBlocks } from "../transcript/screen-chat-view.tsx"
import { ImageRef } from "../transcript/transcript-image.tsx"
import { TaskTitlesFrom } from "../transcript/transcript-parts.tsx"
import { type MenuItem, menu, toast } from "../ui.ts"
import { memberTone } from "../ui/chat/bot.ts"
import { CopyButton, writeClipboard } from "../ui/controls/copy-button.tsx"
import { SentLinks } from "./bot-group-handoff.tsx"
import { type GroupMsg, judgeFailures } from "./bot-group-messages.ts"
import { OfferCard } from "./bot-group-offer.tsx"
import { OwnerAvatar } from "./bot-owner.tsx"

const NO_DETAILS: ReadonlyMap<number, ReactNode> = new Map()

export interface StreamActions {
  readonly reply: (m: GroupMsg) => void
  readonly boardItems?: (ids: readonly string[]) => void
  readonly thread?: (m: GroupMsg) => void
  readonly board: (m: GroupMsg) => void
  readonly reveal: (ref: string) => void
  readonly stop?: (m: GroupMsg) => void
  readonly answer?: (m: GroupMsg, key: string) => void
  readonly me?: () => void
  readonly offer?: (m: GroupMsg, picks: readonly number[] | null) => void
  readonly hand?: (m: GroupMsg) => void
  readonly handItem?: (item: BoardItem) => void
  readonly room?: number
  readonly sent?: readonly GroupHandoff[]
  readonly openSent?: (h: GroupHandoff) => void
  readonly sentNames?: ReadonlyMap<string, string>
  readonly model?: AppModel
}

export interface StreamCounts {
  readonly quoted: ReadonlyMap<string, readonly string[]>
  readonly threads: ReadonlyMap<string, number>
}

const FACE = "block size-8 flex-none object-contain"
const NOTE = "m-0 font-sans text-meta text-subtle-foreground"
const META = "mt-0.5 flex flex-wrap items-center gap-x-3 font-sans text-meta"
const FILE =
  "flex min-w-0 max-w-full items-center gap-1 rounded-full border-hairline border-border px-2 py-px text-meta text-muted-foreground"

function Files({ files, bot, model }: { files: readonly GroupFile[]; bot: boolean; model?: AppModel }) {
  return (
    <ul className="m-0 mt-1 flex list-none flex-wrap gap-1 p-0" data-group-files="">
      {files.map((file) =>
        bot && model && file.kind === "image" ? (
          <li key={file.path} data-group-image="">
            <ImageRef model={model} path={file.path} />
          </li>
        ) : (
          <li key={file.path} className={FILE}>
            <Icon name="paperclip" />
            <span className="truncate">{file.name}</span>
            {!bot && file.kind !== "text" && (
              <span className="flex-none text-subtle-foreground">{t("bots.fileUnread")}</span>
            )}
          </li>
        ),
      )}
    </ul>
  )
}

function Face({ m, task, me }: { m: GroupMsg; task: (id: string) => TaskRow | undefined; me?: () => void }) {
  if (!m.who)
    return me ? (
      <Button
        variant="row"
        hit="roomy"
        className="block size-8 cursor-pointer rounded-full focus-visible:outline-1 focus-visible:outline-ring"
        aria-label={t("bots.ownerFace")}
        title={t("bots.ownerFace")}
        data-msg-me=""
        onClick={me}
      >
        <OwnerAvatar className={FACE} />
      </Button>
    ) : (
      <OwnerAvatar className={FACE} />
    )
  return (
    <BotAvatar task={task(m.who.taskId) ?? { repo: m.who.id }} action={m.live ? "working" : "idle"} className={FACE} />
  )
}

type Speaker = Pick<StreamActions, "model"> & { readonly task: (id: string) => TaskRow | undefined }

function Words({ m, model, task }: { m: GroupMsg } & Speaker) {
  const text = <MarkdownView source={m.text} />
  if (!model || (m.who && !task(m.who.taskId))) return text
  return (
    <TaskTitlesFrom model={model} taskId={m.who?.taskId}>
      {text}
    </TaskTitlesFrom>
  )
}

function Body({ m, ...speaker }: { m: GroupMsg } & Speaker) {
  if (m.live || (m.state === "stopped" && m.text))
    return (
      <div className="min-w-0 text-foreground" data-msg-live={m.live ? "" : undefined}>
        <Words m={m} {...speaker} />
        {m.live ? <Dots /> : <p className={NOTE}>{t("bots.cutShort")}</p>}
      </div>
    )
  if (m.state === "said" || m.state === "done")
    return m.text ? (
      <div className="msg-tail min-w-0 text-foreground">
        <Words m={m} {...speaker} />
      </div>
    ) : m.offer ? null : (
      <p className={NOTE}>{t("bots.wroteBoard")}</p>
    )
  if (m.state === "stopped") return <p className={NOTE}>{t("bots.memberStopped", { name: m.who?.name ?? "" })}</p>
  if (m.state === "silent") return <p className={NOTE}>{t("bots.memberNoReply", { name: m.who?.name ?? "" })}</p>
  const key =
    m.state === "unavailable"
      ? "bots.groupUnavailable"
      : m.state === "failed" &&
          (m.fault === "auth" || m.fault === "timeout" || m.fault === "declined" || m.fault === "quota")
        ? (`bots.failed_${m.fault}` as const)
        : (`bots.${m.state as "failed" | "interrupted"}` as const)
  return <ErrorLine>{t(key)}</ErrorLine>
}

const TOOL = `grid size-(--act) cursor-pointer place-items-center rounded-sm text-subtle-foreground hover:text-muted-foreground focus-visible:outline-1 focus-visible:outline-ring ${EASE_COLORS}`

function Tool(props: {
  label: string
  icon: ReactNode
  onClick: (e: MouseEvent<HTMLButtonElement>) => void
  part: string
  menu?: boolean
}) {
  return (
    <Button
      variant="row"
      aria-label={props.label}
      title={props.label}
      aria-haspopup={props.menu ? "menu" : undefined}
      data-msg-action={props.part}
      className={TOOL}
      onClick={props.onClick}
    >
      {props.icon}
    </Button>
  )
}

function msgItems(m: GroupMsg, act: StreamActions, all: boolean): MenuItem[] {
  const items: MenuItem[] = []
  if (all) {
    items.push({ label: t("bots.reply"), run: () => act.reply(m) })
    items.push({
      label: t("bots.copy"),
      run: () =>
        void writeClipboard(m.text).then((ok) => (ok ? toast(t("bots.copied")) : toast(t("menu.copyFailed"), "error"))),
    })
  }
  if (act.thread) items.push({ label: t("bots.openThread"), run: () => act.thread?.(m) })
  items.push({ label: t("bots.toBoard"), run: () => act.board(m) })
  if (act.hand) items.push({ label: t("bots.hand"), run: () => act.hand?.(m) })
  return items
}

const openMenu = (e: MouseEvent<HTMLElement>, items: readonly MenuItem[], at: "pointer" | "below") => {
  e.preventDefault()
  const box = e.currentTarget.getBoundingClientRect()
  const pointed = at === "pointer" && (e.clientX || e.clientY)
  menu.set({
    x: pointed ? e.clientX : box.left,
    y: pointed ? e.clientY : box.bottom + 2,
    right: pointed ? undefined : box.right,
    items,
    target: e.currentTarget,
    fromKeyboard: e.button !== 2,
  })
}

const OWN_PRESS = "a, button, input, textarea, select, [data-msg-offer]"

export function Row(props: {
  m: GroupMsg
  members?: readonly GroupMember[]
  head: boolean
  task: (id: string) => TaskRow | undefined
  locale: string
  act: StreamActions
  counts: StreamCounts
}) {
  const { m, head, act } = props
  const said = (m.state === "said" || m.state === "done") && !!m.text
  const quoted = props.counts.quoted.get(m.ref) ?? []
  const threaded = props.counts.threads.get(m.ref) ?? 0
  const name = m.who ? memberLabel(m.who) : t("bots.you")
  const sent = act.sent?.filter((h) => !h.item && h.from === m.ref) ?? []
  const tools = said && (
    <div
      data-msg-actions=""
      className={`pointer-events-none absolute right-1 ${m.offer ? "top-0.5" : "bottom-0.5"} z-1 flex h-(--act) opacity-0 transition-opacity duration-120 group-hover/msg:pointer-events-auto group-hover/msg:opacity-100 group-has-focus-visible/msg:pointer-events-auto group-has-focus-visible/msg:opacity-100 touch:group-focus-within/msg:pointer-events-auto touch:group-focus-within/msg:opacity-100`}
    >
      <Tool part="reply" label={t("bots.reply")} icon={<Icon name="reply" />} onClick={() => act.reply(m)} />
      <CopyButton variant="row" data-msg-action="copy" className={TOOL} label={t("bots.copy")} text={m.text} />
      <Tool
        part="more"
        menu
        label={t("menu.more")}
        icon={<Icon name="more" />}
        onClick={(e) => openMenu(e, msgItems(m, act, false), "below")}
      />
    </div>
  )
  const onMenu = (e: MouseEvent<HTMLDivElement>) => {
    if (!said || window.getSelection()?.toString()) return
    if (e.target instanceof Element && e.target.closest(OWN_PRESS)) return
    openMenu(e, msgItems(m, act, true), "pointer")
  }
  const who = m.who
  const stop = m.live && who && act.stop && (
    <div data-msg-stop="" className="absolute right-1 bottom-0.5 z-1 flex h-(--act) motion-safe:animate-fade-in">
      <Tool
        part="stop"
        label={t("bots.stopOne", { name: who.name })}
        icon={<Icon name="stop" />}
        onClick={() => act.stop?.(m)}
      />
    </div>
  )
  return (
    <div
      data-msg={m.ref}
      tabIndex={-1}
      onContextMenu={onMenu}
      className={`group/msg relative flex gap-2.5 rounded-md px-2 [--act:1.25rem] touch:[--act:2.25rem] ${head ? "mt-2.5 pt-1" : ""} pb-0.5 outline-none focus-visible:bg-accent/50 transition-colors duration-120 motion-safe:animate-fade-in data-flash:bg-primary-soft`}
    >
      <div className="w-8 flex-none">{head && <Face m={m} task={props.task} me={act.me} />}</div>
      <div className="min-w-0 flex-1">
        {head && (
          <div className="flex min-w-0 items-baseline gap-2 leading-5">
            <strong className={`truncate text-body font-semibold ${memberTone(props.members, m.who?.taskId)}`}>
              {name}
            </strong>
            {m.at && (
              <time
                className="flex-none font-sans text-meta text-subtle-foreground"
                dateTime={new Date(m.at).toISOString()}
              >
                {clock(m.at)}
              </time>
            )}
          </div>
        )}
        {m.quote && (
          <Button
            variant="row"
            data-msg-quote={m.quote.ref}
            className="mt-0.5 flex max-w-full cursor-pointer items-center gap-1.5 border-l-2 border-border pl-2 text-left font-sans text-meta text-muted-foreground hover:border-primary hover:text-foreground"
            onClick={() => act.reveal(m.quote?.ref ?? "")}
          >
            <Icon name="reply" />
            <span className="flex-none font-medium">{m.quote.member?.name ?? t("bots.you")}</span>
            <span className="truncate">{m.quote.excerpt}</span>
          </Button>
        )}
        <Body m={m} model={act.model} task={props.task} />
        {m.ask && act.answer && (
          <div data-group-ask={m.ask.id}>
            <ScreenBlocks
              blocks={[]}
              details={NO_DETAILS}
              menu={{
                title: m.ask.title,
                tabs: m.ask.steps?.map((step, i) => ({ ...step, keys: `step:${i}` })),
                body: m.ask.body,
                options: m.ask.options.map((option) => ({ ...option, keys: option.key })),
              }}
              skip={m.ask.options.some((option) => option.key === "deny") ? undefined : "deny"}
              onAnswer={(key) => act.answer?.(m, key)}
            />
          </div>
        )}
        {m.files && m.files.length > 0 && <Files files={m.files} bot={!!m.who} model={act.model} />}
        {m.offer && act.offer && <OfferCard m={m} room={act.room} take={(picks) => act.offer?.(m, picks)} />}
        {(quoted.length > 0 || threaded > 0 || (m.board?.length ?? 0) > 0 || sent.length > 0) && (
          <div className={META}>
            {quoted.length > 0 && (
              <Button variant="link" data-msg-replies={m.ref} onClick={() => act.reveal(quoted[0] ?? "")}>
                {quoted.length === 1 ? t("bots.replyOne") : t("bots.replyMany", { count: quoted.length })}
              </Button>
            )}
            {threaded > 0 && act.thread && (
              <Button variant="link" data-msg-thread={m.ref} onClick={() => act.thread?.(m)}>
                {t("bots.inThread")}
              </Button>
            )}
            {m.board && m.board.length > 0 && m.text && (
              <Button variant="link" data-msg-board={m.ref} onClick={() => act.boardItems?.(m.board ?? [])}>
                {t("bots.boardCount", { count: m.board.length })}
              </Button>
            )}
            {act.openSent && <SentLinks sent={sent} all={act.sent} names={act.sentNames} open={act.openSent} />}
          </div>
        )}
      </div>
      {tools}
      {stop}
    </div>
  )
}

export function TurnNote({ turn }: { turn: GroupTurn }) {
  if (turn.ended !== "fuse" && turn.ended !== "stopped") return null
  if (turn.ended === "stopped" && turn.replies.some((r) => r.state === "stopped" && r.text)) return null
  return (
    <p className={`${NOTE} ml-12 mt-1`} data-group-ended={turn.ended}>
      {t(turn.ended === "fuse" ? "bots.fuse" : "bots.turnStopped")}
    </p>
  )
}

export function JudgeNote({ turn }: { turn: GroupTurn }) {
  const failed = judgeFailures(turn)
  if (!failed.size) return null
  return (
    <div className="ml-12.5 mt-1 flex flex-col gap-1" data-group-judge-failed="">
      {[...failed].map(([fault, members]) => (
        <div key={fault} data-judge-fault={fault} data-judge-names={members.map((m) => m.handle).join(" ")}>
          <ErrorLine>{t(`bots.judgeFailed_${fault}`, { names: members.map((m) => m.name).join(", ") })}</ErrorLine>
        </div>
      ))}
    </div>
  )
}
