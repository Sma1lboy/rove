import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { memo, useCallback, useMemo, useRef, useState } from "react"
import { flyFromComposer } from "../bots/bot-hello.tsx"
import { t } from "../i18n/index.ts"
import { clock } from "../lib/when.ts"
import type { AppModel } from "../model.ts"
import { wroteSoul } from "../mods/rove-api-brief.ts"
import { useNarrow } from "../shell/layout.ts"
import * as s from "../ui/chat/transcript.ts"
import { CopyButton } from "../ui/controls/copy-button.tsx"
import { ReplyMarkdown, typedFrom } from "./decode-text.tsx"
import { failedLine } from "./failed-turn.tsx"
import { foldedSteps } from "./live/turn.ts"
import { attached, flies } from "./outbox.tsx"
import { PageButton, pagesShown } from "./refs/shown-page.tsx"
import { isAsk } from "./tool-results.ts"
import type { Entry, ToolLine } from "./transcript-data.ts"
import { type EntryActs, entryUnchanged } from "./transcript-entry.ts"
import { attachmentRead } from "./transcript-image-store.ts"
import { ImageRef } from "./transcript-image.tsx"
import { CompactionRow, NoticeRow, Thinking, ToolRow, ToolsFold, type TranscriptShow } from "./transcript-parts.tsx"
import { FileThumbs, OwnerLabel, SentReplies, type TranscriptPerspective, ViaLabel } from "./transcript-via.tsx"

const timeOf = (at: string): string => (Number.isNaN(Date.parse(at)) ? "" : clock(at))

const INTERRUPTED = /^\[Request interrupted by user[^\]]*\]$/

function ForkButton({ fork }: { fork: () => Promise<void> | undefined }) {
  const [busy, setBusy] = useState(false)
  return (
    <Button
      variant="icon"
      aria-label={t("rewind.fork")}
      title={t("rewind.fork")}
      data-tp-part="entry-fork"
      busy={busy}
      aria-busy={busy || undefined}
      onClick={() => {
        setBusy(true)
        void fork()?.finally(() => setBusy(false))
      }}
    >
      <Icon name="git-fork" />
    </Button>
  )
}

export const EntryView = memo(function EntryView(props: {
  model: AppModel
  taskId: string
  entry: Entry
  failed: ReadonlySet<string>
  declined: ReadonlySet<string>
  outputs: ReadonlyMap<string, string>
  toolImages: ReadonlyMap<string, readonly string[]>
  ended: ReadonlyMap<string, string>
  live: boolean
  tail: number
  answered?: boolean
  thinking?: string
  show: TranscriptShow
  flash: boolean
  locale: string
  acts: EntryActs
  forkAt?: string
  perspective?: TranscriptPerspective
  reaction?: string
  reactor?: string
}) {
  const { entry, acts, forkAt, perspective } = props
  const reactedLater = useRef(props.reaction === undefined).current
  // biome-ignore lint/correctness/useExhaustiveDependencies: the short form of a Commit press is in the page's language
  const said = useMemo(
    () => (entry.role === "user" ? attached(entry.text) : { text: entry.text, images: [], files: [] }),
    [entry.role, entry.text, props.locale],
  )
  const fresh = useRef(flies(entry)).current
  const typing = useRef(
    entry.role === "assistant" && (typedFrom(said.text) ?? said.text.length) < said.text.length,
  ).current
  const images = [...new Set([...said.images, ...(entry.images ?? [])])]
  const files = [...new Set([...said.files, ...(entry.files ?? [])])]
  const hasSaid = said.text !== "" || images.length > 0 || files.length > 0
  const worked = (id: string) => (props.outputs.has(id) || props.ended.has(id)) && !props.failed.has(id)
  const sent = entry.tools.filter((tool) => tool.reply && !props.failed.has(tool.callId))
  const narrow = useNarrow()
  const pages = narrow && !perspective ? pagesShown(entry.tools, props.outputs, worked) : null
  const answered = entry.tools.filter(
    (tool) =>
      pages?.has(tool) ||
      isAsk(tool.input, props.outputs.get(tool.callId), props.failed.has(tool.callId)) ||
      (props.outputs.has(tool.callId) && wroteSoul(tool, props.failed.has(tool.callId))),
  )
  const steps = entry.tools.filter((tool) => !sent.includes(tool) && !answered.includes(tool))
  const { tail } = props
  const [reading, setReading] = useState(false)
  const foldedWas = useRef(0)
  const watchReading = useCallback((box: HTMLDivElement) => {
    const look = () => setReading(box.querySelector("details[open]") !== null)
    box.addEventListener("toggle", look, true)
    return () => box.removeEventListener("toggle", look, true)
  }, [])
  const folded = reading ? foldedWas.current : foldedSteps(steps.length, tail)
  foldedWas.current = folded
  const row = (tool: ToolLine, i: number) => {
    const began = Date.parse(tool.at ?? entry.at)
    const ended = Date.parse(props.ended.get(tool.callId) ?? "")
    return (
      <ToolRow
        key={i}
        tool={tool}
        failed={props.failed.has(tool.callId)}
        declined={props.declined.has(tool.callId)}
        output={props.outputs.get(tool.callId)}
        ran={ended >= began ? ended - began : undefined}
        began={began}
        running={props.live && !props.ended.has(tool.callId) && !props.outputs.has(tool.callId)}
        plain={tail > 0 && i >= folded}
        show={props.show}
      />
    )
  }
  const lines = steps.map(row)
  const shots = [...new Set(entry.tools.flatMap((tool) => props.toolImages.get(tool.callId) ?? []))]
  const bad = (folded > 0 ? steps.slice(0, folded) : steps).filter(
    (tool) => props.failed.has(tool.callId) && !props.declined.has(tool.callId),
  ).length
  const isMineAsParticipant =
    perspective?.role === "participant" &&
    entry.via?.connector === "participant" &&
    entry.via.participantId === perspective.id
  const isOwnerInSharedView =
    (perspective?.role === "participant" || perspective?.role === "guest") && entry.role === "user" && !entry.via
  const side =
    entry.via?.connector === "inbox"
      ? "assistant"
      : isMineAsParticipant
        ? "user"
        : isOwnerInSharedView
          ? "other"
          : entry.via && !entry.via.owner
            ? "other"
            : entry.role
  if (entry.compaction) return <CompactionRow entry={entry} flash={props.flash} when={timeOf(entry.at)} />
  if (entry.notice) return <NoticeRow entry={entry} flash={props.flash} when={timeOf(entry.at)} />
  const rewinds = acts.rewind !== undefined && entry.ref !== undefined
  const lost = failedLine(entry)
  if (lost) return lost
  if (entry.interrupted || (entry.role === "user" && INTERRUPTED.test(entry.text)))
    return (
      <p className={s.CHAT_INTERRUPTED} data-index={entry.index} data-tp-part="interrupted">
        {t("transcript.interrupted")}
      </p>
    )
  return (
    <article
      className={s.chatTurnClass({ ...props, role: side })}
      data-index={entry.index}
      data-tp-part="entry"
      data-role={entry.role}
      data-lead={!hasSaid && (steps.length > 0 || sent.length === 0) ? "tool" : undefined}
      onContextMenu={acts.menu && ((e) => acts.menu?.(e, entry, forkAt))}
    >
      {props.thinking && <Thinking text={props.thinking} />}
      {entry.role === "system" && (
        <span className={s.chatWho(entry.role)} data-tp-part="entry-who">
          {t("transcript.system")}
        </span>
      )}
      {entry.via && <ViaLabel model={props.model} via={entry.via} at={entry.at} perspective={perspective} />}
      {isOwnerInSharedView && <OwnerLabel hostName={perspective?.hostName} />}
      {hasSaid && (
        <div ref={fresh && side === "user" ? flyFromComposer : undefined} className={s.chatSaidClass(side, fresh)}>
          {said.text !== "" && (
            <div data-tp-part="entry-text">
              <ReplyMarkdown typing={typing} cards={entry.role === "assistant"} source={said.text} />
            </div>
          )}
          {images.length > 0 && (
            <div className={s.CHAT_IMAGES}>
              {images.map((path) => (
                <ImageRef key={path} model={props.model} path={path} read={attachmentRead(path, props.taskId)} />
              ))}
            </div>
          )}
          {files.length > 0 && <FileThumbs paths={files} />}
          {props.reaction && side === "user" && (
            <span
              key={props.reaction}
              className={reactedLater ? s.CHAT_REACTION_IN : s.CHAT_REACTION}
              role={reactedLater ? "status" : "img"}
              aria-label={t("bots.reacted", { name: props.reactor ?? "", emoji: props.reaction })}
              data-tp-part="reaction"
            >
              {props.reaction}
            </span>
          )}
        </div>
      )}
      {folded > 0 && (
        <ToolsFold
          count={folded}
          earlier={folded < steps.length}
          bad={bad}
          calm={props.answered}
          open={props.show.open}
          className={hasSaid ? s.CHAT_ROW_AFTER_SAID : s.CHAT_ROW_STEP}
        >
          {lines.slice(0, folded)}
        </ToolsFold>
      )}
      {folded < steps.length && (
        <div
          ref={watchReading}
          className={folded === 0 && hasSaid ? s.CHAT_ROW_AFTER_SAID : s.CHAT_ROW_STEP}
          data-tp-part="recent-steps"
        >
          {lines.slice(folded)}
        </div>
      )}
      {answered.map((tool, i) => {
        const page = pages?.get(tool)
        return page ? (
          <div key={tool.callId} className={s.CHAT_ROW_AFTER_SAID}>
            <PageButton model={props.model} taskId={props.taskId} page={page} />
          </div>
        ) : (
          row(tool, steps.length + i)
        )
      })}
      {sent.length > 0 && <SentReplies sent={sent} said={said.text} />}
      {shots.length > 0 && (
        <div className={s.CHAT_IMAGES} data-tp-part="tool-images">
          {shots.map((path) => (
            <ImageRef key={path} model={props.model} path={path} read={attachmentRead(path, props.taskId)} />
          ))}
        </div>
      )}
      {(said.text !== "" || sent.length > 0) && (entry.role !== "user" || acts.remember || rewinds) && (
        <footer
          className={entry.role !== "user" ? s.CHAT_FOOT : rewinds ? s.CHAT_FOOT_MINE : s.CHAT_FOOT_MINE_TOUCH}
          data-tp-part="entry-head"
        >
          <CopyButton
            label={t("transcript.copy")}
            title={`${t("transcript.copy")} · ${timeOf(entry.at)}`}
            data-tp-part="entry-copy"
            text={() => acts.text(entry)}
          />
          {acts.quote && (
            <Button
              variant="icon"
              aria-label={t("chatbar.quote")}
              title={t("chatbar.quote")}
              data-tp-part="entry-quote"
              onClick={() => acts.quote?.(entry)}
            >
              <Icon name="reply" />
            </Button>
          )}
          {acts.remember && (
            <Button
              variant="icon"
              className={s.CHAT_FOOT_ACTION_TOUCH}
              aria-label={t("transcript.remember")}
              title={t("transcript.remember")}
              data-tp-part="entry-remember"
              onClick={() => acts.remember?.(entry)}
            >
              <Icon name="bookmark" />
            </Button>
          )}
          {rewinds && (
            <Button
              variant="icon"
              aria-label={t("rewind.act")}
              title={t("rewind.act")}
              data-tp-part="entry-rewind"
              onClick={() => acts.rewind?.(entry)}
            >
              <Icon name="history" />
            </Button>
          )}
          {forkAt && acts.fork && <ForkButton fork={() => acts.fork?.(entry, forkAt)} />}
        </footer>
      )}
    </article>
  )
}, entryUnchanged)
