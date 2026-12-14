import {
  GROUP_FILES,
  GROUP_FILE_TEXT,
  GROUP_MESSAGE_LIMIT,
  GROUP_QUEUE,
  GROUP_ROUNDS,
  GROUP_TEXT_FILE_BYTES,
  type GroupFile,
  type GroupQueued,
  type GroupThread,
  type GroupTurn,
  groupBusy,
  groupTargets,
  memberLabel,
} from "@sma1lboy/rove-core/bots/group.ts"
import { IconAt, IconMessages, IconPaperclip } from "@tabler/icons-react"
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { AttachPicker, type Attachment, AttachmentThumbs, useAttachments, useFileDrop } from "./attachments.tsx"
import { BotAvatar } from "./bot-avatar.tsx"
import { GroupBack, GroupHead } from "./bot-group-head.tsx"
import { useChatPicker } from "./chat-tools.tsx"
import { everyVisible } from "./every-visible.ts"
import { t } from "./i18n/index.ts"
import { useLinkBadges } from "./link-badges.tsx"
import { MarkdownView } from "./markdown-view.tsx"
import type { AppModel } from "./model.ts"
import { usePromptField } from "./prompt-field.ts"
import { useRemembered } from "./remembered.ts"
import { useStore } from "./store.ts"
import { getDraft, setDraft, subscribeDrafts } from "./term-drafts.ts"
import { toast } from "./ui.ts"
import { BOT_ROW_SUB } from "./ui/bot.ts"
import { Button } from "./ui/button.tsx"
import { ChatChip, QueueRows, SendOrStop, chatTool } from "./ui/chat-composer.tsx"
import { Dots } from "./ui/dots.tsx"
import { ErrorLine } from "./ui/error-line.tsx"
import { PANE } from "./ui/shell.ts"
import { SectionPending } from "./ui/stale.tsx"
import { COMPOSER_LAYER, ClipGlyph, TermComposerBar } from "./ui/term-composer.tsx"
import { CHAT, CHAT_BUBBLE_IN, CHAT_FILES, CHAT_SAID, CHAT_THREAD, chatTurnClass } from "./ui/transcript.ts"

const GROUP_REPLY = "mt-4 min-w-0"
const GROUP_REPLY_NEXT = "mt-3 min-w-0"
const GROUP_AVATAR = "block size-7 flex-none object-contain"
const GROUP_NAME = "block truncate text-meta leading-5 font-medium text-muted-foreground"
const GROUP_ROUND = "m-0 mb-2 text-center font-sans text-meta text-subtle-foreground"
const GROUP_FILE =
  "flex min-w-0 max-w-full items-center gap-1 rounded-full border-hairline border-border px-2 py-px text-meta text-muted-foreground"

function fileScope(list: readonly Attachment[]): string {
  const shut: string[] = []
  const big: string[] = []
  const cut: string[] = []
  let room = GROUP_FILE_TEXT
  for (const a of list) {
    if (a.kind === "image" || a.kind === "pdf" || a.mime.startsWith("image/")) shut.push(a.name)
    else if (a.size > GROUP_TEXT_FILE_BYTES) big.push(a.name)
    else {
      if (a.size > room) cut.push(a.name)
      room -= a.size
    }
  }
  const names = (list: string[]) => list.join(", ")
  return [
    shut.length ? t("bots.filesShut", { names: names(shut) }) : "",
    big.length ? t("bots.filesBig", { names: names(big) }) : "",
    cut.length ? t("bots.filesLong", { names: names(cut), kb: GROUP_FILE_TEXT / 1000 }) : "",
  ]
    .filter(Boolean)
    .join(" ")
}

function Files({ files }: { files: readonly GroupFile[] }) {
  return (
    <ul className={CHAT_FILES} data-group-files="">
      {files.map((file) => (
        <li key={file.path} className={GROUP_FILE}>
          <IconPaperclip className="size-3.5 flex-none" aria-hidden="true" />
          <span className="truncate">{file.name}</span>
          {file.kind !== "text" && <span className="flex-none text-subtle-foreground">{t("bots.fileUnread")}</span>}
        </li>
      ))}
    </ul>
  )
}

function Turn({ turn, tasks }: { turn: GroupTurn; tasks: readonly TaskRow[] }) {
  const working = turn.replies.find((r) => r.state === "pending")
  const rounds = turn.rounds ?? 1
  const shown = turn.replies.filter((r) => r.state !== "stopped")
  const skipped = turn.replies.length - shown.length
  return (
    <>
      <div className={chatTurnClass({ role: "user", flash: false })}>
        <div className={CHAT_BUBBLE_IN}>
          <MarkdownView source={turn.text} />
        </div>
        {turn.files && turn.files.length > 0 && <Files files={turn.files} />}
      </div>
      {shown.map((reply, i) => {
        const { member, state } = reply
        const task = tasks.find((row) => row.id === member.taskId)
        const round = reply.round ?? 1
        const opens = rounds > 1 && shown[i - 1]?.round !== round
        return (
          <div key={`${member.taskId}-${round}`} className={i ? GROUP_REPLY_NEXT : GROUP_REPLY} data-group-reply="">
            {opens && <p className={GROUP_ROUND}>{t("bots.round", { round, rounds })}</p>}
            <div className="flex min-w-0 items-start gap-2.5">
              <BotAvatar
                task={task ?? { repo: member.id }}
                action={working === reply ? "working" : "idle"}
                className={GROUP_AVATAR}
              />
              <div className="min-w-0 flex-1">
                <strong className={GROUP_NAME}>{memberLabel(member)}</strong>
                {state === "done" ? (
                  <div className={`${CHAT_SAID} motion-safe:animate-fade-in`}>
                    <MarkdownView source={reply.text ?? ""} />
                  </div>
                ) : state === "pending" ? (
                  <span className={BOT_ROW_SUB}>
                    {working === reply ? (
                      <>
                        {t("bots.working")} <Dots />
                      </>
                    ) : (
                      t("bots.pending")
                    )}
                  </span>
                ) : (
                  <ErrorLine>{t(state === "unavailable" ? "bots.groupUnavailable" : `bots.${state}`)}</ErrorLine>
                )}
              </div>
            </div>
          </div>
        )
      })}
      {skipped > 0 && (
        <p className={GROUP_ROUND} data-group-skipped="">
          {t("bots.skipped", { count: skipped })}
        </p>
      )}
    </>
  )
}

function History({
  model,
  id,
  before,
  tasks,
}: { model: AppModel; id: string; before: number; tasks: readonly TaskRow[] }) {
  const read = useRemembered<{ turns: GroupTurn[] }>(model, "bots.groupHistory", { id, before })
  const [more, setMore] = useState(false)
  if (!read.value) return <SectionPending {...read} onRetry={read.reload} rows={2} />
  const { turns } = read.value
  const first = turns[0]?.seq ?? 1
  return (
    <>
      {first > 1 &&
        (more ? (
          <History model={model} id={id} before={first} tasks={tasks} />
        ) : (
          <Button variant="link" onClick={() => setMore(true)}>
            {t("transcript.older")}
          </Button>
        ))}
      {turns.map((turn) => (
        <Turn key={turn.seq} turn={turn} tasks={tasks} />
      ))}
    </>
  )
}

function GroupComposer({
  model,
  thread,
  disabled,
  reload,
}: {
  model: AppModel
  thread: GroupThread
  disabled: boolean
  reload: () => void
}) {
  const { group, turn, queue = [] } = thread
  const key = `bot-group/${group.id}`
  const text = useSyncExternalStore(subscribeDrafts, () => getDraft(key))
  const setText = (value: string) => setDraft(key, value)
  const [failed, setFailed] = useState(false)
  const [sending, setSending] = useState(false)
  const [discuss, setDiscuss] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const { attachments, attach, remove, ready, clear } = useAttachments(
    model,
    (message) => toast(message, "error"),
    `rove.web.attach.${key}`,
  )
  const fileDrop = useFileDrop(attach)
  const prompt = usePromptField({ onChange: setText, onEnter: () => void send() })
  const badges = useLinkBadges({
    model,
    value: text,
    onChange: setText,
    area: field,
    field: prompt,
    onFilePaste: fileDrop.onPaste,
    layer: COMPOSER_LAYER,
  })
  const picker = useChatPicker({
    model,
    task: undefined,
    on: true,
    text,
    setText,
    field,
    members: [...group.members, { handle: "everyone", name: t("bots.everyone") }].map(({ handle, name }) => ({
      key: handle,
      group: "session",
      name: handle,
      note: name === handle ? "" : name,
      insert: `@${handle} `,
    })),
  })
  const message = badges.expand(text).trim()
  const rounds = discuss ? GROUP_ROUNDS : 1
  const targets = groupTargets(group.members, message, rounds)
  const busy = groupBusy(turn) || queue.some((q) => !q.state)
  const error =
    message.length > GROUP_MESSAGE_LIMIT
      ? t("bots.tooLong", { limit: GROUP_MESSAGE_LIMIT })
      : attachments.length > GROUP_FILES
        ? t("bots.tooManyFiles", { limit: GROUP_FILES })
        : !targets.length
          ? t("bots.badMention")
          : discuss && targets.length < 2
            ? t("bots.discussNeedsTwo")
            : queue.length >= GROUP_QUEUE && busy
              ? t("bots.queueFull")
              : null
  const ready_ = !!message && !/(?:^|\s)@$/.test(message) && !sending && !disabled && !error
  async function send() {
    if (!ready_) return
    setFailed(false)
    setSending(true)
    try {
      const files = (await ready()).flatMap((a) => (a.path ? [{ path: a.path, name: a.name }] : []))
      await model.client.request("bots.groupSend", {
        id: group.id,
        updated: group.updated,
        text: message,
        queue: true,
        ...(files.length && { files }),
        ...(rounds > 1 && { rounds }),
      })
      setText("")
      clear()
      setDiscuss(false)
    } catch {
      setFailed(true)
    } finally {
      reload()
      setSending(false)
    }
  }
  const cancel = async (item: GroupQueued) => {
    try {
      await model.client.request("bots.groupCancel", { id: group.id, queued: item.id })
      return true
    } catch {
      toast(t("bots.queueGone"), "error")
      return false
    } finally {
      reload()
    }
  }
  const resumable = !groupBusy(turn) && queue.some((q) => !q.state)
  const names = targets.map((m) => m.name).join(" · ")
  const plan = discuss
    ? targets.length > 1
      ? t("bots.discussTargets", { names, count: targets.length * rounds })
      : ""
    : message && targets.length
      ? t("bots.groupTargets", { names })
      : ""
  const scope = fileScope(attachments)
  return (
    <>
      <ErrorLine>{error ?? (failed ? t("bots.groupSendError") : null)}</ErrorLine>
      {scope && (
        <p className="m-0 px-3 pb-1 text-meta text-muted-foreground" data-group-file-scope="">
          {scope}
        </p>
      )}
      <TermComposerBar
        value={text}
        placeholder={t("bots.groupPrompt")}
        fieldRef={field}
        inPackage={{}}
        busy={sending}
        drop={fileDrop.drop}
        attached={
          attachments.length > 0 && <AttachmentThumbs attachments={attachments} onRemove={remove} returnFocus={field} />
        }
        attach={
          <>
            <AttachPicker className={chatTool()} title={t("layout.composerAttach")} disabled={sending} onFiles={attach}>
              <span className="sr-only">{t("layout.composerAttach")}</span>
              <ClipGlyph />
            </AttachPicker>
            <ChatChip
              part="group-mention"
              icon={<IconAt />}
              label={t("bots.mention")}
              title={t("bots.mention")}
              onClick={() => {
                const before = text.slice(0, field.current?.selectionStart)
                picker.openAt(badges.insert(/\S$/.test(before) ? " @" : "@", true))
              }}
            />
            {group.members.length > 1 && (
              <Button
                variant="row"
                className={chatTool(discuss)}
                aria-pressed={discuss}
                title={t("bots.discussHint", { rounds: GROUP_ROUNDS })}
                aria-label={t("bots.discussHint", { rounds: GROUP_ROUNDS })}
                data-tp-part="group-discuss"
                onClick={() => setDiscuss(!discuss)}
              >
                <IconMessages aria-hidden="true" />
              </Button>
            )}
          </>
        }
        queue={
          <QueueRows
            items={queue}
            tag={(item) => (item.state ? t("bots.queueStale") : t("chatbar.queued"))}
            removeLabel={t("chatbar.queueRemove")}
            onRemove={(item) => void cancel(item)}
          />
        }
        bar={{
          start: resumable ? (
            <Button
              variant="link"
              data-group-resume=""
              onClick={() =>
                void model.client
                  .request("bots.groupResume", { id: group.id })
                  .catch(() => {})
                  .finally(reload)
              }
            >
              {t("bots.queueResume")}
            </Button>
          ) : (
            <span className={BOT_ROW_SUB} data-group-plan="">
              {plan}
            </span>
          ),
          end: (
            <SendOrStop
              ready={ready_}
              busy={sending}
              stops={groupBusy(turn) && !message}
              sendLabel={t(busy ? "bots.queueSend" : "chatbar.send")}
              stopLabel={t("bots.stopReplies")}
              onStop={() =>
                turn && void model.client.request("bots.groupStop", { id: group.id, seq: turn.seq }).finally(reload)
              }
            />
          ),
        }}
        menu={picker.menu}
        onChange={(e) => {
          prompt.onChange(e)
          picker.track(e.currentTarget)
        }}
        onSelect={(e) => {
          badges.field.onSelect(e)
          picker.track(e.currentTarget)
        }}
        onScroll={badges.field.onScroll}
        layer={badges.layer}
        onKeyDown={(e) => {
          if (!picker.onKeyDown(e)) badges.field.onKeyDown(e)
        }}
        onBlur={picker.blur}
        onPaste={badges.field.onPaste}
        onSend={() => void send()}
      />
    </>
  )
}

export function GroupChat({ model, id, back }: { model: AppModel; id: string; back: () => void }) {
  const tasks = useStore(model.tasks)?.tasks ?? []
  const read = useRemembered<GroupThread>(model, "bots.groupRead", { id })
  const thread = (!read.failed && read.value) || null
  const { group, turn } = thread ?? {}
  const gone = read.failed && /Unknown group/.test(read.error ?? "")
  const busy = groupBusy(turn ?? null)
  const waiting = busy || !!thread?.queue?.some((q) => !q.state)
  useEffect(() => {
    if (waiting) return everyVisible(1200, read.reload)
    window.addEventListener("focus", read.reload)
    return () => window.removeEventListener("focus", read.reload)
  }, [waiting, read.reload])
  const scroll = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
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
  return (
    <div className={`${PANE} flex-col`} data-group-chat="">
      <div className={`${CHAT} mx-auto w-full max-w-3xl`} data-bot="">
        {group ? (
          <GroupHead model={model} group={group} locked={busy || read.stale} saved={read.reload} back={back} />
        ) : (
          <GroupBack back={back} />
        )}
        <div
          className={CHAT_THREAD}
          ref={scroll}
          onScroll={(e) => {
            const el = e.currentTarget
            follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 50
          }}
        >
          <div ref={list} className="pt-3">
            {!group &&
              (gone ? (
                <p className="mx-auto my-10 max-w-80 text-center text-muted-foreground">{t("bots.groupGone")}</p>
              ) : (
                <SectionPending {...read} onRetry={read.reload} />
              ))}
            {group && !turn && (
              <p className="mx-auto my-10 max-w-80 text-center text-muted-foreground">
                {t("bots.groupHint", { name: group.members[0]?.name ?? "" })}
              </p>
            )}
            {turn && (
              <>
                {turn.seq > 1 && <History key={turn.seq} model={model} id={id} before={turn.seq} tasks={tasks} />}
                <Turn turn={turn} tasks={tasks} />
              </>
            )}
          </div>
        </div>
        {thread && (
          <div className="px-2 pb-1">
            <GroupComposer
              model={model}
              thread={thread}
              disabled={read.stale}
              reload={() => {
                follow.current = true
                read.reload()
              }}
            />
          </div>
        )}
      </div>
    </div>
  )
}
