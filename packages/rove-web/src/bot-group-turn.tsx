import { type GroupFile, type GroupTurn, memberLabel } from "@sma1lboy/rove-core/bots/group.ts"
import { IconPaperclip } from "@tabler/icons-react"
import type { TaskRow } from "rove-bridge/protocol"
import { BotAvatar } from "./bot-avatar.tsx"
import { t } from "./i18n/index.ts"
import { MarkdownView } from "./markdown-view.tsx"
import { BOT_ROW_SUB } from "./ui/bot.ts"
import { Dots } from "./ui/dots.tsx"
import { ErrorLine } from "./ui/error-line.tsx"
import { CHAT_BUBBLE_IN, CHAT_FILES, CHAT_SAID, chatTurnClass } from "./ui/transcript.ts"

const GROUP_REPLY = "mt-4 min-w-0"
const GROUP_REPLY_NEXT = "mt-3 min-w-0"
const GROUP_AVATAR = "block size-7 flex-none object-contain"
const GROUP_NAME = "block truncate text-meta leading-5 font-medium text-muted-foreground"
const GROUP_NOTE = "m-0 mt-3 font-sans text-meta text-subtle-foreground motion-safe:animate-fade-in"
const GROUP_FILE =
  "flex min-w-0 max-w-full items-center gap-1 rounded-full border-hairline border-border px-2 py-px text-meta text-muted-foreground"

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

const names = (list: readonly { member: { name: string } }[]) => list.map((r) => r.member.name).join(", ")

export function Turn({ turn, tasks }: { turn: GroupTurn; tasks: readonly TaskRow[] }) {
  const working = turn.replies.find((r) => r.state === "pending")
  const shown = turn.replies.filter((r) => !["pending", "silent", "stopped"].includes(r.state))
  const said = (taskId: string) => turn.replies.some((r) => r.state === "done" && r.member.taskId === taskId)
  const passed = turn.replies.filter((r) => r.state === "silent" && !said(r.member.taskId))
  const quiet =
    !working && turn.ended === "quiet" && turn.replies.length > 0 && turn.replies.every((r) => r.state === "silent")
  const face = (member: GroupTurn["replies"][number]["member"], working: boolean) => (
    <BotAvatar
      task={tasks.find((row) => row.id === member.taskId) ?? { repo: member.id }}
      action={working ? "working" : "idle"}
      className={GROUP_AVATAR}
    />
  )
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
        return (
          <div key={`${member.taskId}-${i}`} className={i ? GROUP_REPLY_NEXT : GROUP_REPLY} data-group-reply={state}>
            <div className="flex min-w-0 items-start gap-2.5">
              {face(member, false)}
              <div className="min-w-0 flex-1">
                <strong className={GROUP_NAME}>{memberLabel(member)}</strong>
                {state === "done" ? (
                  <div className={`${CHAT_SAID} motion-safe:animate-fade-in`}>
                    <MarkdownView source={reply.text ?? ""} />
                  </div>
                ) : (
                  <ErrorLine>
                    {t(
                      state === "unavailable"
                        ? "bots.groupUnavailable"
                        : reply.stage === "judge"
                          ? "bots.judgeFailed"
                          : `bots.${state as "failed" | "interrupted"}`,
                    )}
                  </ErrorLine>
                )}
              </div>
            </div>
          </div>
        )
      })}
      {working && (
        <div
          className={`${shown.length ? GROUP_REPLY_NEXT : GROUP_REPLY} flex min-w-0 items-center gap-2.5`}
          data-group-working={working.stage ?? "reply"}
        >
          {face(working.member, true)}
          <span className={BOT_ROW_SUB}>
            {t(working.stage === "judge" ? "bots.judging" : "bots.replying", { name: working.member.name })} <Dots />
          </span>
        </div>
      )}
      {!working && !quiet && passed.length > 0 && (
        <p className={GROUP_NOTE} data-group-passed="">
          {t("bots.passed", { names: names(passed) })}
        </p>
      )}
      {quiet && (
        <p className={GROUP_NOTE} data-group-quiet="">
          {t("bots.nobodySpoke")}
        </p>
      )}
      {turn.ended === "fuse" && (
        <p className={GROUP_NOTE} data-group-fuse="">
          {t("bots.fuse")}
        </p>
      )}
      {turn.ended === "stopped" && (
        <p className={GROUP_NOTE} data-group-stopped="">
          {t("bots.turnStopped")}
        </p>
      )}
    </>
  )
}
