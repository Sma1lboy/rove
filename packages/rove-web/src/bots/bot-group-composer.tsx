import {
  GROUP_FILES,
  GROUP_FILE_TEXT,
  GROUP_MESSAGE_LIMIT,
  GROUP_QUEUE,
  GROUP_TEXT_FILE_BYTES,
  type GroupMember,
  type GroupQueued,
  type GroupQuote,
  type GroupThread,
  groupBusy,
} from "@sma1lboy/rove-core/bots/group.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { ChatChip, QueueRows, SendOrStop, chatTool } from "@sma1lboy/rove-ui/chat-composer.tsx"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import { ErrorLine } from "@sma1lboy/rove-ui/error-line.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { type RefObject, useEffect, useRef, useState, useSyncExternalStore } from "react"
import { BotAvatar } from "../bot-avatar.tsx"
import { t } from "../i18n/index.ts"
import { ahead } from "../lib/remembered.ts"
import type { AppModel } from "../model.ts"
import { useLinkBadges } from "../review/link-badges.tsx"
import { useStore } from "../store.ts"
import { getDraft, holdDraft, setDraft, subscribeDrafts } from "../terminal/composer/term-drafts.ts"
import {
  AttachPicker,
  type Attachment,
  AttachmentThumbs,
  useAttachments,
  useFileDrop,
} from "../transcript/attachments.tsx"
import { useChatPicker } from "../transcript/chat-tools.tsx"
import { usePromptField } from "../transcript/prompt-field.ts"
import { UploadFailure } from "../transcript/uploads/errors.ts"
import { toast } from "../ui.ts"
import { COMPOSER_LAYER, ClipGlyph, TermComposerBar } from "../ui/chat/term-composer.tsx"
import { HINT } from "../ui/controls/text.ts"
import { StatusGlyph } from "../ui/status/status-orb.tsx"
import { holdUploads, sendFromBox } from "../unsent/box.ts"
import { LeftInGroup, typeBack } from "../unsent/left-notice.tsx"
import { dropFailed, onceKey } from "../unsent/log.ts"
import { queuedInGroup, takeBack } from "../unsent/take-back.ts"
import { type GroupMsg, typing } from "./bot-group-messages.ts"
import {
  type GroupSending,
  addSending,
  arrived,
  dropSending,
  groupSending,
  patchSending,
  sendingRows,
} from "./group-sending.ts"

const MENU_FACE = "block size-5 flex-none object-contain text-muted-foreground"
const MENU_STATE = "flex flex-none items-center gap-1 text-meta text-subtle-foreground"
const REPLYING = { kind: "running", since: 0 } as const
const MEMBER_STATE = {
  typing: "bots.memberTyping",
  off: "bots.memberOff",
} as const

export const groupDraftKey = (id: string, thread?: string) => `bot-group/${id}${thread ? `#${thread}` : ""}`

function fileScope(list: readonly Attachment[]): string {
  const shut: string[] = []
  const big: string[] = []
  const cut: string[] = []
  let room = GROUP_FILE_TEXT
  for (const a of list) {
    if (a.kind === "image" || a.kind === "pdf" || a.mime.startsWith("image/")) shut.push(a.name)
    else if ((a.size ?? 0) > GROUP_TEXT_FILE_BYTES) big.push(a.name)
    else {
      if ((a.size ?? 0) > room) cut.push(a.name)
      room -= a.size ?? 0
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

export async function cancelQueued(model: AppModel, id: string, item: GroupQueued, edits = false): Promise<boolean> {
  const args = { id, queued: item.id }
  try {
    await ahead(
      model,
      "bots.groupRead",
      { id },
      (now: GroupThread) => ({
        ...now,
        ...(now.queue && { queue: now.queue.filter((q) => q.id !== item.id) }),
      }),
      () =>
        edits
          ? takeBack(model, "bots.groupCancel", args, queuedInGroup(id, item))
          : model.client.request("bots.groupCancel", args),
    )
    return true
  } catch (err) {
    const sent = err instanceof Error && /Already sent/.test(err.message)
    toast(t(sent ? "bots.queueGone" : "bots.queueCancelFailed"), "error")
    return false
  }
}

export async function resumeQueue(model: AppModel, id: string): Promise<void> {
  try {
    // act-ok: 3 恢复排队的链接等待时变三个点
    await model.client.request("bots.groupResume", { id })
  } catch (err) {
    toast(t("bots.queueResumeFailed"), "error")
    throw err
  }
}

function ReplyPreview({ m, cancel }: { m: GroupMsg; cancel: () => void }) {
  return (
    <div
      className="mx-1 mb-1 flex min-w-0 items-center gap-2 rounded-item bg-accent/50 py-1 pr-1 pl-2 font-sans text-meta text-muted-foreground motion-safe:animate-fade-in"
      data-group-replying={m.ref}
    >
      <Icon name="reply" />
      <span className="flex-none font-medium text-foreground">
        {t("bots.replyingTo", { name: m.who?.name ?? t("bots.you") })}
      </span>
      <span className="min-w-0 flex-1 truncate">{m.text}</span>
      <Button variant="icon" aria-label={t("bots.cancelReply")} title={t("bots.cancelReply")} onClick={cancel}>
        <Icon name="close" />
      </Button>
    </div>
  )
}

export function GroupComposer({
  model,
  thread,
  disabled,
  confirm,
  reload,
  reply,
  clearReply,
  quoteBack,
  inThread,
  fieldRef,
}: {
  model: AppModel
  thread: GroupThread
  disabled: boolean
  confirm?: () => Promise<GroupThread>
  reload: () => void
  reply?: GroupMsg | null
  clearReply?: () => void
  quoteBack?: (quote: GroupQuote) => void
  inThread?: string
  fieldRef?: RefObject<HTMLTextAreaElement | null>
}) {
  const { group, turn, queue = [] } = thread
  const tasks = useStore(model.tasks)?.tasks ?? []
  const key = groupDraftKey(group.id, inThread)
  const text = useSyncExternalStore(subscribeDrafts, () => getDraft(key))
  const setText = (value: string) => setDraft(key, value)
  const [failed, setFailed] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [resuming, setResuming] = useState(false)
  const own = useRef<HTMLTextAreaElement>(null)
  const editing = useRef<string | null>(null)
  const replyNow = useRef(reply)
  replyNow.current = reply
  const sentReply = useRef<GroupMsg | null>(null)
  const sentFiles = useRef<readonly string[]>([])
  const field = fieldRef ?? own
  const { attachments, attach, remove, retry, open, ready, uploading, restore, clear } = useAttachments(
    model,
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
  const writing = typing(turn)
  const picker = useChatPicker({
    model,
    task: undefined,
    on: true,
    text,
    setText,
    field,
    members: [
      ...group.members.map((member) => {
        const task = tasks.find((row) => row.id === member.taskId)
        const busy = writing.some((m) => m.taskId === member.taskId)
        const state = busy ? "typing" : task ? null : "off"
        return {
          key: member.handle,
          group: "session" as const,
          name: member.name,
          note: `@${member.handle}`,
          insert: `@${member.handle} `,
          dim: !task,
          lead: <BotAvatar task={task ?? { repo: member.id }} className={MENU_FACE} />,
          trail: state && (
            <span className={MENU_STATE} data-member-state={state}>
              {busy && <StatusGlyph status={REPLYING} />}
              {t(MEMBER_STATE[state])}
            </span>
          ),
        }
      }),
      {
        key: "everyone",
        group: "session" as const,
        name: "everyone",
        note: t("bots.everyone"),
        insert: "@everyone ",
        lead: (
          <span className="grid size-5 flex-none place-items-center text-muted-foreground">
            <Icon name="users-group" size="md" />
          </span>
        ),
      },
    ],
    insert: (item) => {
      const member = group.members.find((m) => m.handle === item.key)
      return badges.mention(member?.name ?? "everyone", member?.handle ?? "everyone")
    },
  })
  const message = badges.expand(text).trim()
  const busy = groupBusy(turn) || queue.some((q) => !q.state)
  const error =
    message.length > GROUP_MESSAGE_LIMIT
      ? t("bots.tooLong", { limit: GROUP_MESSAGE_LIMIT })
      : attachments.length > GROUP_FILES
        ? t("bots.tooManyFiles", { limit: GROUP_FILES })
        : queue.length >= GROUP_QUEUE && busy
          ? t("bots.queueFull")
          : null
  const waiting = useStore(groupSending)
  useEffect(() => {
    for (const one of waiting) if (one.id === group.id && arrived(one, turn, queue)) dropSending(one.key)
  }, [waiting, group.id, turn, queue])
  const ready_ = !!message && !/(?:^|\s)@$/.test(message) && !sending && !(disabled && !confirm) && !error
  async function send() {
    if (!ready_) return
    const replying = replyNow.current ?? null
    const fileIds = attachments.map((a) => a.id)
    const own = new Set(fileIds)
    sentFiles.current = fileIds
    sentReply.current = replying
    setFailed(null)
    setSending(true)
    const post = {
      id: group.id,
      text: message,
      ...(replying && { replyTo: replying.ref }),
      ...(inThread && { thread: inThread }),
    }
    const one: GroupSending = {
      key: onceKey(),
      id: group.id,
      ...(inThread && { thread: inThread }),
      text: message,
      at: Date.now(),
      after: turn?.seq ?? 0,
      ...(replying && {
        quote: {
          ref: replying.ref,
          ...(replying.who && { member: replying.who }),
          excerpt: replying.text.split("\n")[0] ?? "",
        },
      }),
      toQueue: groupBusy(turn) || queue.some((q) => !q.state),
    }
    const hold = holdDraft(key)
    addSending(one)
    setText("")
    // act-ok: 2 占位在 group-sending.ts
    const uploaded = holdUploads(key, "bots.groupSend", post, uploading())
    let sent = false
    try {
      const files = (await ready(own)).flatMap((a) => (a.path ? [{ path: a.path, name: a.name }] : []))
      const now = disabled && confirm ? (await confirm()).group : group
      const same = (list: readonly GroupMember[]) =>
        list
          .map((m) => m.taskId)
          .sort()
          .join()
      if (same(now.members) !== same(group.members)) {
        setFailed(t("bots.groupMembersChanged"))
        return
      }
      // act-ok: 2 占位在 group-sending.ts
      const going = sendFromBox<{ seq?: number | null; queued?: string }>(model.client, key, "bots.groupSend", {
        ...post,
        updated: now.updated,
        queue: true,
        ...(files.length && { files }),
      })
      uploaded()
      const said = await going
      sent = true
      if (said?.queued) patchSending(one.key, { queued: said.queued, toQueue: true })
      else if (typeof said?.seq === "number") patchSending(one.key, { seq: said.seq, toQueue: false })
      else dropSending(one.key)
      if (said?.queued || typeof said?.seq === "number") setTimeout(() => dropSending(one.key), 8_000)
      clear(own)
      if (replying && replyNow.current === replying) clearReply?.()
    } catch (err) {
      const why = err instanceof Error ? err.message : ""
      setFailed(
        err instanceof UploadFailure
          ? why
          : /Unknown group/.test(why)
            ? t("bots.groupGone")
            : /not found/.test(why)
              ? t("bots.quoteMissing")
              : t("bots.groupSendError"),
      )
    } finally {
      if (!sent) {
        dropSending(one.key)
        typeBack(key, message)
      }
      hold()
      uploaded()
      reload()
      setSending(false)
    }
  }
  const cancel = (item: GroupQueued, edits = false) => cancelQueued(model, group.id, item, edits)
  const here = queue.filter((q) => q.thread === inThread)
  const elsewhere = queue.length - here.length
  const edit = async (item: GroupQueued) => {
    if (editing.current === item.id) return
    if (editing.current || text.trim() || attachments.length || reply) return toast(t("bots.queueEditBusy"), "error")
    editing.current = item.id
    const back = await cancel(item, true).finally(() => {
      editing.current = null
    })
    if (!back) return
    const typed = getDraft(key)
    setText(typed.trim() ? `${item.text}\n${typed}` : item.text)
    if (item.files?.length) restore(item.files)
    if (item.quote && replyNow.current) toast(t("bots.queueEditReplyKept"), "error")
    else if (item.quote) quoteBack?.(item.quote)
    field.current?.focus()
  }
  const resumable = !groupBusy(turn) && queue.some((q) => !q.state)
  const resume = () => {
    if (resuming) return
    setResuming(true)
    void resumeQueue(model, group.id)
      .catch(() => {})
      .finally(() => {
        setResuming(false)
        reload()
      })
  }
  const shownAttachments = sending ? attachments.filter((a) => !sentFiles.current.includes(a.id)) : attachments
  const scope = fileScope(attachments)
  useEffect(() => {
    if (text === "") dropFailed(key)
  }, [text, key])
  return (
    <>
      <LeftInGroup
        model={model}
        id={group.id}
        thread={inThread}
        updated={group.updated}
        onEdit={(words, files) => {
          typeBack(key, words)
          if (files.length) restore(files)
          field.current?.focus()
        }}
        onSent={reload}
      />
      <ErrorLine>{error ?? failed}</ErrorLine>
      {scope && (
        <p className="m-0 px-3 pb-1 text-meta text-muted-foreground" data-group-file-scope="">
          {scope}
        </p>
      )}
      {reply && clearReply && !(sending && sentReply.current === reply) && (
        <ReplyPreview m={reply} cancel={clearReply} />
      )}
      <TermComposerBar
        composerKey={key}
        value={text}
        placeholder={t(inThread ? "bots.threadPrompt" : "bots.groupPrompt")}
        fieldRef={field}
        inPackage={{}}
        busy={false}
        drop={fileDrop.drop}
        attached={
          shownAttachments.length > 0 && (
            <AttachmentThumbs
              attachments={shownAttachments}
              onRemove={remove}
              onRetry={retry}
              onOpen={open}
              returnFocus={field}
            />
          )
        }
        attach={
          <>
            <AttachPicker className={chatTool()} title={t("layout.composerAttach")} disabled={sending} onFiles={attach}>
              <span className="sr-only">{t("layout.composerAttach")}</span>
              <ClipGlyph />
            </AttachPicker>
            <ChatChip
              part="group-mention"
              icon={<Icon name="at" size="md" />}
              label={t("bots.mention")}
              title={t("bots.mention")}
              onClick={() => {
                const before = text.slice(0, field.current?.selectionStart)
                picker.openAt(badges.insert(/\S$/.test(before) ? " @" : "@", true))
              }}
            />
          </>
        }
        queue={
          <>
            <QueueRows
              items={[...here, ...sendingRows(waiting, group.id, inThread)]}
              name={t("chatbar.queued")}
              tag={(item) => ({ label: t(item.state ? "bots.queueStale" : "chatbar.queued"), plain: !item.state })}
              fixed={(item) => !!item.quote && !quoteBack}
              editLabel={t("chatbar.queueEdit")}
              removeLabel={t("chatbar.queueRemove")}
              onEdit={(item) => void edit(item)}
              onRemove={(item) => void cancel(item)}
              canEdit={(item) => !item.id.startsWith("sending:")}
              canRemove={(item) => !item.id.startsWith("sending:")}
            />
            {here.some((q) => q.state) && (
              <p className={`m-0 px-3 py-1 ${HINT}`} data-group-queue-stale="">
                {t("bots.queueStaleWhy")}
              </p>
            )}
            {elsewhere > 0 && (
              <p className={`m-0 px-3 py-1 ${HINT}`} data-group-queue-elsewhere={elsewhere}>
                {t(inThread ? "bots.queueOutside" : "bots.queueInThreads", { count: elsewhere })}
              </p>
            )}
          </>
        }
        bar={{
          start: resumable ? (
            <Button variant="link" busy={resuming} data-group-resume="" onClick={resume}>
              {resuming ? <Dots /> : t("bots.queueResume")}
            </Button>
          ) : null,
          end: (
            <SendOrStop
              ready={ready_ || sending}
              busy={sending}
              stops={false}
              sendLabel={t(busy ? "bots.queueSend" : "chatbar.send")}
              stopLabel=""
              onStop={() => {}}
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
          if (e.key === "Escape" && reply && clearReply && !picker.menu) {
            clearReply()
            return
          }
          if (!picker.onKeyDown(e)) badges.field.onKeyDown(e)
        }}
        onBlur={picker.blur}
        onPaste={badges.field.onPaste}
        onSend={() => void send()}
      />
    </>
  )
}
