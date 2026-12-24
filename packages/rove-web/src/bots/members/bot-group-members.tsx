import { memberLabel } from "@sma1lboy/rove-core/bots/group.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Icon } from "@sma1lboy/rove-ui/icon.tsx"
import { SECTION, SECTION_HEAD } from "@sma1lboy/rove-ui/section.tsx"
import { BotAvatar } from "../../bot-avatar.tsx"
import { t } from "../../i18n/index.ts"
import { useRemembered } from "../../lib/remembered.ts"
import { openTaskRow } from "../../rail/rail-keys.ts"
import { BOT_AVATAR_ROW, memberTone } from "../../ui/chat/bot.ts"
import { stopMember } from "../bot-group-activity.tsx"
import { engineErrors, typing } from "../bot-group-messages.ts"
import type { SideProps } from "../bot-group-side.tsx"
import { OwnerAvatar, openOwnerLook } from "../bot-owner.tsx"
import { botPose } from "../bots.ts"

const COUNT = "font-normal tabular-nums"
const ROW = "-mx-2 flex min-h-11 items-center gap-1 rounded-md pr-1 transition-colors duration-120 hover:bg-accent/50"

const MEMBER_FAULT = {
  auth: "bots.memberAuth",
  timeout: "bots.memberTimedOut",
  declined: "bots.memberDeclined",
  answer: "bots.memberUnclear",
  engine: "bots.memberEngineError",
  quota: "bots.memberQuota",
} as const

export function Members(props: SideProps) {
  const { group, turn } = props
  const info = useRemembered<{ members: { taskId: string; role: string }[] }>(props.model, "bots.groupInfo", {
    id: group.id,
  })
  const busy = typing(turn, props.runs)
  const broken = engineErrors(turn)
  return (
    <section className={SECTION} data-group-members="">
      <h3 className={SECTION_HEAD}>
        {t("bots.sideMembers")}
        <span className={COUNT}>{group.members.length + 1}</span>
      </h3>
      <ul className="m-0 flex list-none flex-col p-0">
        <li className="flex min-h-11 items-center gap-2.5 py-1.5" data-group-owner="">
          <OwnerAvatar className="block size-8 flex-none object-contain" />
          <span className="min-w-0 flex-auto truncate font-medium text-foreground">{t("bots.you")}</span>
          <span className="flex-none font-sans text-meta text-subtle-foreground">{t("bots.owner")}</span>
          <Button
            variant="icon"
            className="flex-none"
            aria-label={t("bots.ownerFace")}
            title={t("bots.ownerFace")}
            data-owner-face=""
            onClick={() => openOwnerLook(props.model)}
          >
            <Icon name="edit" size="md" />
          </Button>
        </li>
        {group.members.map((member) => {
          const task = props.task(member.taskId)
          const now = busy.some((m) => m.taskId === member.taskId)
          const run = props.runs?.find((r) => r.member.taskId === member.taskId && r.working)
          const role = info.value?.members.find((m) => m.taskId === member.taskId)?.role
          const state = now
            ? "bots.memberTyping"
            : run
              ? "bots.memberWorking"
              : !task
                ? "bots.memberUnavailable"
                : broken.has(member.taskId)
                  ? MEMBER_FAULT[broken.get(member.taskId) ?? "engine"]
                  : null
          const chat = t("bots.memberChat", { name: member.name })
          return (
            <li
              key={member.taskId}
              className={`group/member ${ROW}`}
              data-group-member={member.handle}
              data-member-act={now ? "typing" : run ? "working" : ""}
            >
              <Button
                variant="row"
                className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-left"
                title={t("bots.memberMention", { name: member.name })}
                data-member-mention={member.handle}
                onClick={() => props.mention(member)}
              >
                <BotAvatar
                  task={task ?? { repo: member.id }}
                  action={now || run ? "working" : task ? botPose(task) : "idle"}
                  className={BOT_AVATAR_ROW}
                />
                <span className="min-w-0 flex-auto">
                  <span className="flex min-w-0 items-baseline gap-2">
                    <span className={`min-w-0 truncate font-medium ${memberTone(group.members, member.taskId)}`}>
                      {memberLabel(member)}
                    </span>
                    {state && (
                      <span
                        className={`flex flex-none items-center gap-1 font-sans text-meta ${now ? "text-primary" : run ? "text-success" : "text-error"}`}
                        data-member-state={broken.has(member.taskId) && !now && task ? "engine-error" : ""}
                      >
                        {run && !now && <span className="size-1.5 rounded-full bg-success" aria-hidden />}
                        {t(state)}
                      </span>
                    )}
                  </span>
                  {role && <span className="block truncate font-sans text-meta text-muted-foreground">{role}</span>}
                </span>
              </Button>
              {run || props.runs?.some((r) => r.member.taskId === member.taskId) ? (
                <Button
                  variant="link"
                  className="flex-none"
                  data-member-process={member.handle}
                  onClick={() => props.openProcess(member.taskId)}
                >
                  {t("bots.memberProcess")}
                </Button>
              ) : now && turn ? (
                <Button
                  variant="link"
                  className="flex-none"
                  aria-label={t("bots.stopOne", { name: member.name })}
                  onClick={() => stopMember(props.model, group.id, turn.seq, member, props.reload)}
                >
                  {t("bots.stopReplies")}
                </Button>
              ) : (
                task && (
                  <Button
                    variant="icon"
                    className="flex-none opacity-0 transition-opacity group-hover/member:opacity-100 focus-visible:opacity-100 touch:opacity-100"
                    aria-label={chat}
                    title={chat}
                    data-member-chat={member.handle}
                    onClick={() => openTaskRow(props.model, member.taskId)}
                  >
                    <Icon name="message" size="md" />
                  </Button>
                )
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
