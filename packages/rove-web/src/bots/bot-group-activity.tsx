import { type GroupMember, type GroupRun, type GroupTurn, groupBusy } from "@sma1lboy/rove-core/bots/group.ts"
import { Button } from "@sma1lboy/rove-ui/button.tsx"
import { Dots } from "@sma1lboy/rove-ui/dots.tsx"
import type { TaskRow } from "rove-bridge/protocol"
import { t } from "../i18n/index.ts"
import type { AppModel } from "../model.ts"
import { openMenu, toast } from "../ui.ts"
import { typing } from "./bot-group-messages.ts"
import { FaceStack } from "./bot-group-rows.tsx"

export function stopMember(model: AppModel, id: string, seq: number, member: GroupMember, done: () => void) {
  void model.client
    .request("bots.groupStop", { id, seq, member: member.taskId })
    .then(() => toast(t("bots.memberStopped", { name: member.name })))
    .catch(() => toast(t("bots.stopError"), "error"))
    .finally(done)
}

export function ActivityStrip(props: {
  model: AppModel
  id: string
  turn: GroupTurn | null
  runs?: readonly GroupRun[]
  task: (id: string) => TaskRow | undefined
  reload: () => void
}) {
  const { model, id, turn } = props
  const list = typing(turn, props.runs)
  const first = list[0]
  if (!first) return null
  const seqOf = (member: GroupMember) =>
    props.runs?.find((r) => r.member.taskId === member.taskId)?.trigger ?? turn?.seq ?? 0
  const label =
    list.length === 1
      ? t("bots.actTyping", { name: first.name })
      : list.length === 2
        ? t("bots.actTwo", { a: first.name, b: list[1]?.name ?? "" })
        : t("bots.actMany", { a: first.name, count: list.length - 1 })
  return (
    <Button
      variant="row"
      aria-haspopup="menu"
      data-group-activity={list.length}
      className="mx-3 mb-1 flex h-7 min-w-0 max-w-full cursor-pointer items-center gap-2 self-start rounded-full py-0.5 pr-2.5 pl-1 font-sans text-meta text-muted-foreground transition-colors duration-120 hover:bg-accent hover:text-foreground motion-safe:animate-fade-in"
      onClick={(e) =>
        openMenu(e, [
          ...list.map((member) => ({
            label: t("bots.stopOne", { name: member.name }),
            run: () => stopMember(model, id, seqOf(member), member, props.reload),
          })),
          ...(turn && groupBusy(turn)
            ? [
                {
                  label: t("bots.stopAll"),
                  section: "all",
                  danger: true,
                  run: () =>
                    void model.client
                      .request("bots.groupStop", { id, seq: turn.seq })
                      .catch(() => toast(t("bots.stopError"), "error"))
                      .finally(props.reload),
                },
              ]
            : []),
        ])
      }
    >
      <FaceStack members={list} task={props.task} size="size-5" />
      <span className="truncate">{label}</span>
      <Dots />
    </Button>
  )
}
