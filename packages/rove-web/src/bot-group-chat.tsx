import {
  type BotGroup,
  GROUP_MESSAGE_LIMIT,
  type GroupThread,
  type GroupTurn,
  groupBusy,
  groupRecipients,
  memberLabel,
} from "@sma1lboy/rove-core/bots/group.ts"
import { IconAt, IconDots } from "@tabler/icons-react"
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react"
import type { TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "./bot-avatar.tsx"
import { GroupDialog, dissolveGroup } from "./bot-group-dialog.tsx"
import { useChatPicker } from "./chat-tools.tsx"
import { everyVisible } from "./every-visible.ts"
import { t } from "./i18n/index.ts"
import { useLinkBadges } from "./link-badges.tsx"
import { MarkdownView } from "./markdown-view.tsx"
import type { AppModel } from "./model.ts"
import { usePromptField } from "./prompt-field.ts"
import { openMenu } from "./rail-view.tsx"
import { useRemembered } from "./remembered.ts"
import { useStore } from "./store.ts"
import { getDraft, setDraft, subscribeDrafts } from "./term-drafts.ts"
import { dialog } from "./ui.ts"
import { BOT_AVATAR_ROW, BOT_ROW_SUB, BOT_ROW_TEXT } from "./ui/bot.ts"
import { Button } from "./ui/button.tsx"
import { ChatChip, SendOrStop } from "./ui/chat-composer.tsx"
import { Dots } from "./ui/dots.tsx"
import { ErrorLine } from "./ui/error-line.tsx"
import { Mark } from "./ui/glyph.tsx"
import { PAGE, PAGE_TITLE } from "./ui/page.ts"
import { SectionPending } from "./ui/stale.tsx"
import { COMPOSER_LAYER, TermComposerBar } from "./ui/term-composer.tsx"
import { CHAT, CHAT_BUBBLE_IN, CHAT_SAID, CHAT_THREAD, chatTurnClass } from "./ui/transcript.ts"

function Turn({ turn, tasks }: { turn: GroupTurn; tasks: readonly TaskRow[] }) {
  const working = turn.replies.find((r) => r.state === "pending")
  return (
    <>
      <div className={chatTurnClass({ role: "user", flash: false })}>
        <div className={CHAT_BUBBLE_IN}>
          <MarkdownView source={turn.text} />
        </div>
      </div>
      {turn.replies.map((reply) => {
        const { member, state } = reply
        const task = tasks.find((row) => row.id === member.taskId)
        return (
          <div key={member.taskId} className={chatTurnClass({ role: "assistant", flash: false })}>
            <div className="flex min-w-0 items-start gap-2.5">
              <BotAvatar
                task={task ?? { repo: member.id }}
                action={working === reply ? "working" : "idle"}
                className={BOT_AVATAR_ROW}
              />
              <div className="min-w-0 flex-1">
                <strong className="block truncate text-meta text-muted-foreground">{memberLabel(member)}</strong>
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
  group,
  disabled,
  reload,
}: {
  model: AppModel
  group: BotGroup
  disabled: boolean
  reload: () => void
}) {
  const key = `bot-group/${group.id}`
  const text = useSyncExternalStore(subscribeDrafts, () => getDraft(key))
  const setText = (value: string) => setDraft(key, value)
  const [failed, setFailed] = useState(false)
  const [sending, setSending] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const prompt = usePromptField({ onChange: setText, onEnter: () => void send() })
  const badges = useLinkBadges({
    model,
    value: text,
    onChange: setText,
    area: field,
    field: prompt,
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
  const targets = groupRecipients(group.members, message)
  const error =
    message.length > GROUP_MESSAGE_LIMIT
      ? t("bots.tooLong", { limit: GROUP_MESSAGE_LIMIT })
      : !targets.length
        ? t("bots.badMention")
        : null
  const ready = !!message && !/(?:^|\s)@$/.test(message) && !sending && !disabled && !error
  async function send() {
    if (!ready) return
    setFailed(false)
    setSending(true)
    try {
      await model.client.request("bots.groupSend", { id: group.id, updated: group.updated, text: message })
      setText("")
    } catch {
      setFailed(true)
    } finally {
      reload()
      setSending(false)
    }
  }
  return (
    <>
      <ErrorLine>{error ?? (failed ? t("bots.groupSendError") : null)}</ErrorLine>
      <TermComposerBar
        value={text}
        placeholder={t("bots.groupPrompt")}
        fieldRef={field}
        inPackage={{}}
        busy={sending}
        attach={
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
        }
        bar={{
          start: (
            <span className={BOT_ROW_SUB}>
              {targets.length > 0 && t("bots.groupTargets", { names: targets.map(memberLabel).join(" · ") })}
            </span>
          ),
          end: (
            <SendOrStop
              ready={ready}
              busy={sending}
              stops={false}
              sendLabel={t("chatbar.send")}
              stopLabel={t("chatbar.stop")}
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
  const { group, turn } = (!read.failed && read.value) || {}
  const gone = read.failed && /Unknown group/.test(read.error ?? "")
  const busy = groupBusy(turn ?? null)
  useEffect(() => {
    if (busy) return everyVisible(1200, read.reload)
    window.addEventListener("focus", read.reload)
    return () => window.removeEventListener("focus", read.reload)
  }, [busy, read.reload])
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
    <div className={`${PAGE} flex min-w-0 flex-col narrow:px-2`}>
      <div className={`${CHAT} mx-auto w-full max-w-3xl`} data-bot="">
        <div className="flex items-center gap-2 border-b-hairline border-line pb-3">
          <Button variant="icon" className="touch:size-10" aria-label={t("bots.groups")} onClick={back}>
            <Mark is="back" />
          </Button>
          {group && (
            <>
              <div className={BOT_ROW_TEXT}>
                <h1 className={`${PAGE_TITLE} truncate`}>{group.name}</h1>
                <span className="truncate text-meta text-foreground" data-group-roles="">
                  {t("bots.youOwner")}
                </span>
                <span className={BOT_ROW_SUB}>
                  {group.members
                    .map((m, i) => (i ? memberLabel(m) : t("bots.defaultMember", { name: memberLabel(m) })))
                    .join(" · ")}
                </span>
              </div>
              <Button
                className="flex-none"
                disabled={busy || read.stale}
                onClick={() => dialog.set(<GroupDialog model={model} group={group} saved={read.reload} />)}
              >
                {t("bots.editGroup")}
              </Button>
              <Button
                variant="icon"
                className="flex-none touch:size-10"
                aria-label={t("bots.groupActions")}
                title={t("bots.groupActions")}
                aria-haspopup="menu"
                disabled={busy || read.stale}
                onClick={(e) =>
                  openMenu(e, [
                    {
                      label: t("bots.dissolve"),
                      section: "danger",
                      danger: true,
                      run: () => dissolveGroup(model, group),
                    },
                  ])
                }
              >
                <IconDots aria-hidden="true" />
              </Button>
            </>
          )}
        </div>
        <div
          className={CHAT_THREAD}
          ref={scroll}
          onScroll={(e) => {
            const el = e.currentTarget
            follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 50
          }}
        >
          <div ref={list}>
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
        {group && (
          <GroupComposer
            model={model}
            group={group}
            disabled={busy || read.stale}
            reload={() => {
              follow.current = true
              read.reload()
            }}
          />
        )}
      </div>
    </div>
  )
}
